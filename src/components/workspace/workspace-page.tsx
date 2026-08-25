"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, DatabaseZap, ShieldCheck } from "lucide-react";

import { QuestionPanel } from "@/components/question/question-panel";
import { PlatformShell } from "@/components/platform/platform-shell";
import { ResultsPanel } from "@/components/results/results-panel";
import { DataSetupPanel } from "@/components/upload/data-setup-panel";
import { ApiClientError } from "@/lib/api/client";
import {
  askQuestion,
  getDatasetSummary,
  transcribeVoice,
  uploadContextDocument,
  uploadDataset,
} from "@/lib/api/endpoints";
import {
  type AskRequest,
  type AskResponse,
  type ClarificationQuestion,
  type ContextUpload,
} from "@/lib/api/types";
import { queryKeys } from "@/lib/state/queryClient";
import { createRequestId } from "@/lib/utils/request-id";

type FinalAskResponse = Extract<AskResponse, { needs_clarification: false }>;

type UploadProgress = {
  completed: number;
  total: number;
};

function toErrorMessage(error: unknown) {
  if (error instanceof ApiClientError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Unexpected error";
}

function toRequestId(error: unknown) {
  if (error instanceof ApiClientError) {
    return error.requestId;
  }

  return null;
}

export function WorkspacePage() {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState("");
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [clarificationQuestions, setClarificationQuestions] = useState<
    ClarificationQuestion[]
  >([]);
  const [response, setResponse] = useState<FinalAskResponse | null>(null);
  const [contextDocs, setContextDocs] = useState<ContextUpload[]>([]);
  const [contextProgress, setContextProgress] = useState<UploadProgress | null>(null);
  const [lastAskRequestId, setLastAskRequestId] = useState<string | null>(null);
  const [isSetupExpanded, setIsSetupExpanded] = useState(true);
  const [hasUserToggledSetup, setHasUserToggledSetup] = useState(false);

  const datasetSummaryQuery = useQuery({
    queryKey: queryKeys.datasetSummary,
    queryFn: async () => {
      try {
        const result = await getDatasetSummary(createRequestId("dataset-summary"));
        return result.data;
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) {
          return null;
        }

        throw error;
      }
    },
  });

  const datasetUploadMutation = useMutation({
    mutationFn: (file: File) => uploadDataset(file, createRequestId("upload-dataset")),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.datasetSummary });
    },
  });

  const contextUploadMutation = useMutation({
    mutationFn: (file: File) =>
      uploadContextDocument(file, createRequestId("upload-context")),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.datasetSummary });
    },
  });

  const askMutation = useMutation({
    mutationFn: (payload: AskRequest) => askQuestion(payload, createRequestId("ask")),
    onSuccess: (result) => {
      setLastAskRequestId(result.requestId);
      setConversationId(result.data.conversation_id);

      if (result.data.needs_clarification) {
        setClarificationQuestions(result.data.clarification_questions);
        return;
      }

      setClarificationQuestions([]);
      setResponse(result.data);
    },
  });

  const askErrorRequestId = useMemo(() => {
    if (askMutation.error instanceof ApiClientError) {
      return askMutation.error.requestId;
    }

    return null;
  }, [askMutation.error]);

  const voiceTranscribeMutation = useMutation({
    mutationFn: (audioBlob: Blob) => {
      const audioFile = new File([audioBlob], "voice-input.webm", {
        type: audioBlob.type || "audio/webm",
      });
      return transcribeVoice(audioFile, createRequestId("voice-transcribe"));
    },
    onSuccess: (result) => {
      const transcript = result.data.text.trim();

      if (!transcript) {
        return;
      }

      setQuestion((currentQuestion) => {
        const trimmedCurrent = currentQuestion.trim();
        if (!trimmedCurrent) {
          return transcript;
        }

        return `${trimmedCurrent} ${transcript}`;
      });
    },
  });

  const voiceTranscribeErrorRequestId = useMemo(() => {
    if (voiceTranscribeMutation.error instanceof ApiClientError) {
      return voiceTranscribeMutation.error.requestId;
    }

    return null;
  }, [voiceTranscribeMutation.error]);

  const hasSetupErrors =
    datasetSummaryQuery.isError ||
    datasetUploadMutation.isError ||
    contextUploadMutation.isError;

  useEffect(() => {
    if (datasetSummaryQuery.isLoading) {
      return;
    }

    if (hasSetupErrors) {
      setIsSetupExpanded(true);
      return;
    }

    if (!hasUserToggledSetup) {
      setIsSetupExpanded(!datasetSummaryQuery.data);
    }
  }, [
    datasetSummaryQuery.data,
    datasetSummaryQuery.isLoading,
    hasSetupErrors,
    hasUserToggledSetup,
  ]);

  async function handleDatasetUpload(file: File) {
    await datasetUploadMutation.mutateAsync(file);
    setHasUserToggledSetup(false);
    setIsSetupExpanded(false);
  }

  async function handleContextUpload(files: File[]) {
    const uploadedDocs: ContextUpload[] = [];
    setContextProgress({ completed: 0, total: files.length });

    try {
      for (let index = 0; index < files.length; index += 1) {
        const result = await contextUploadMutation.mutateAsync(files[index]);
        uploadedDocs.push(result.data);
        setContextProgress({ completed: index + 1, total: files.length });
      }

      setContextDocs((currentDocs) => [...uploadedDocs, ...currentDocs]);
    } finally {
      setContextProgress(null);
    }
  }

  async function handleAsk() {
    const trimmed = question.trim();

    if (!trimmed) {
      return;
    }

    setQuestion("");
    setResponse(null);
    setPendingQuestion(trimmed);
    setConversationId(undefined);
    setClarificationQuestions([]);

    await askMutation.mutateAsync({
      question: trimmed,
    });
  }

  async function handleClarificationSubmit(clarifications: Record<string, string>) {
    if (!pendingQuestion || !conversationId) {
      return;
    }

    await askMutation.mutateAsync({
      question: pendingQuestion,
      conversation_id: conversationId,
      clarifications,
    });
  }

  async function handleVoiceTranscribe(audioBlob: Blob) {
    await voiceTranscribeMutation.mutateAsync(audioBlob);
  }

  function handleSetupToggle() {
    setHasUserToggledSetup(true);
    setIsSetupExpanded((current) => !current);
  }

  return (
    <PlatformShell>
      <main className="mx-auto w-full max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="space-y-8">
          <header className="grid gap-6 border-b border-border pb-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                <DatabaseZap aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                Grounded analysis workspace
              </p>
              <h1 className="max-w-3xl text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
                Ask the data. Inspect the evidence.
              </h1>
              <p className="mt-3 max-w-2xl text-[15px] leading-6 text-muted-foreground">
                Investigate changes, compare drivers, and trace every conclusion back to
                executed queries and source data.
              </p>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck aria-hidden="true" className="h-4 w-4 text-primary" />
                Read-only queries
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ArrowRight aria-hidden="true" className="h-4 w-4 text-primary" />
                Evidence before claims
              </span>
            </div>
          </header>

          <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] xl:gap-8">
            <div className="order-1 min-w-0 space-y-6">
              <DataSetupPanel
                isExpanded={isSetupExpanded}
                onToggleExpanded={handleSetupToggle}
                summary={datasetSummaryQuery.data ?? null}
                isSummaryLoading={datasetSummaryQuery.isLoading}
                summaryError={
                  datasetSummaryQuery.isError
                    ? toErrorMessage(datasetSummaryQuery.error)
                    : null
                }
                summaryErrorRequestId={
                  datasetSummaryQuery.isError
                    ? toRequestId(datasetSummaryQuery.error)
                    : null
                }
                onDatasetUpload={handleDatasetUpload}
                isDatasetUploading={datasetUploadMutation.isPending}
                datasetUploadError={
                  datasetUploadMutation.isError
                    ? toErrorMessage(datasetUploadMutation.error)
                    : null
                }
                datasetUploadErrorRequestId={
                  datasetUploadMutation.isError
                    ? toRequestId(datasetUploadMutation.error)
                    : null
                }
                docs={contextDocs}
                onContextUpload={handleContextUpload}
                isContextUploading={contextUploadMutation.isPending}
                contextProgress={contextProgress}
                contextUploadError={
                  contextUploadMutation.isError
                    ? toErrorMessage(contextUploadMutation.error)
                    : null
                }
                contextUploadErrorRequestId={
                  contextUploadMutation.isError
                    ? toRequestId(contextUploadMutation.error)
                    : null
                }
                contextDocCount={contextDocs.length}
              />
            </div>

            <div className="order-2 min-w-0 space-y-6">
              <QuestionPanel
                question={question}
                setQuestion={setQuestion}
                onAsk={handleAsk}
                onVoiceTranscribe={handleVoiceTranscribe}
                onSubmitClarifications={handleClarificationSubmit}
                clarificationQuestions={clarificationQuestions}
                canAsk={Boolean(datasetSummaryQuery.data)}
                isAsking={askMutation.isPending}
                isTranscribing={voiceTranscribeMutation.isPending}
                askError={askMutation.isError ? toErrorMessage(askMutation.error) : null}
                askErrorRequestId={askMutation.isError ? askErrorRequestId : null}
                transcribeError={
                  voiceTranscribeMutation.isError
                    ? toErrorMessage(voiceTranscribeMutation.error)
                    : null
                }
                transcribeErrorRequestId={
                  voiceTranscribeMutation.isError ? voiceTranscribeErrorRequestId : null
                }
                className="border-border bg-card shadow-none"
              />
              <ResultsPanel
                response={response}
                isRunning={askMutation.isPending}
                requestId={lastAskRequestId}
                className="border-border bg-card shadow-none"
              />
            </div>
          </div>
        </div>
      </main>
    </PlatformShell>
  );
}
