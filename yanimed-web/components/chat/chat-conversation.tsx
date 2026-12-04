"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { FormEvent } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Mic, Plus, ArrowUp, ChevronDown, Loader2 } from "lucide-react";
import { Message } from "@/components/chat/message";
import { PDFViewer, type PDFViewerRef } from "@/components/chat/pdf-viewer";
import type { ChatMessage, ChatCitation } from "@/lib/types";
import { ApiError, MAX_PROMPT_LENGTH, errorDetails, fetchWithAuth, isRecord, requestAnswer } from "@/lib/api";
import { requestSubjectAnswer } from "@/lib/backend-api";
import { loadSessions, saveSession, sessionTitle, type ChatSession } from "@/lib/chat-storage";
import { useSettings } from "@/lib/settings-context";
import { addRecording, formatDuration, generatedTitle } from "@/lib/recent-recordings";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

const SUBJECT_ANSWER_PHRASES = [
  "Reading your question",
  "Searching your documents",
  "Putting the answer together",
];

interface ChatConversationProps {
  onAsked?: (prompt: string) => void;
  disabledReason?: string;
  subjectId?: string;
  pdfOpen?: boolean;
  onPdfOpenChange?: (open: boolean) => void;
  onAddPdf?: () => void;
}

interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  const scope = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[(?:S)?\d+\]/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>|\s*[-*+]\s+|\s*\d+\.\s+)\s*/gm, "")
    .replace(/\|/g, " ")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function subjectChatError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return "Too many questions. Wait one minute.";
    if (err.status === 503) return "AI is unavailable. Try again shortly.";
    if (err.status === 404) return "Subject or chat not found.";
    if (err.status === 403) return "Request blocked by the API. Check the allowed frontend origin.";
  }
  return "Something went wrong.";
}

function createMessageId(): string {
  return crypto.randomUUID();
}

export function ChatConversation({ onAsked, disabledReason, subjectId, pdfOpen = false, onPdfOpenChange, onAddPdf }: ChatConversationProps) {
  const { settings } = useSettings();
  const voiceEnabled = settings?.yanimedVoice !== false;
  const dictationEnabled = settings?.enableDictation !== false;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedSessionId = searchParams.get("session");
  const requestedMessageId = searchParams.get("message");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const chatIdRef = useRef<string | undefined>(undefined);
  const sessionIdRef = useRef<string | null>(null);
  const loadedSessionIdRef = useRef<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedMessage, setFailedMessage] = useState<{ id: string; prompt: string; assistantId?: string; truncateAfter?: string; branchTo?: number } | null>(null);
  const [isMultiline, setIsMultiline] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const [loadedThreadFor, setLoadedThreadFor] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingStartedRef = useRef<number>(0);

  const [pdfExpanded, setPdfExpanded] = useState(false);
  const [currentPdfPage, setCurrentPdfPage] = useState(1);
  const [pdfZoom, setPdfZoom] = useState(100);
  const [activeCitationIndex, setActiveCitationIndex] = useState(0);
  const [pdfCitations, setPdfCitations] = useState<ChatCitation[]>([]);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const pdfContainerRef = useRef<PDFViewerRef>(null);
  const isMobile = typeof window !== "undefined" && window.innerWidth <= 860;
  const savedScrollTopRef = useRef<number | null>(null);
  const citationAnchorRef = useRef<HTMLElement | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const speechAudioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef("");

  const setPdfOpen = useCallback((open: boolean) => {
    onPdfOpenChange?.(open);
  }, [onPdfOpenChange]);

  const closePdf = useCallback(() => {
    const viewport = viewportRef.current;
    const anchor = citationAnchorRef.current;
    const anchorTop = anchor && viewport
      ? anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top
      : null;
    const savedScrollTop = savedScrollTopRef.current;
    if (viewport && savedScrollTop !== null) {
      requestAnimationFrame(() => {
        const restored = savedScrollTop;
        if (anchorTop !== null && anchor) {
          const nowTop = anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
          viewport.scrollTop = restored + (nowTop - anchorTop);
        } else {
          viewport.scrollTop = restored;
        }
      });
    }
    savedScrollTopRef.current = null;
    citationAnchorRef.current = null;
    onPdfOpenChange?.(false);
    setPdfExpanded(false);
    setActiveCitationIndex(0);
    setPdfCitations([]);
    setDocumentId(null);
  }, [onPdfOpenChange]);

  const canSend = draft.trim().length > 0 && !isPending && !disabledReason;

  const adjustTextareaHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '0px';
    const newHeight = Math.min(textarea.scrollHeight, 160);
    textarea.style.height = `${newHeight}px`;
    setIsMultiline(newHeight > 28);
  }, []);

  const handleTextareaChange = useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(event.target.value);
    requestAnimationFrame(adjustTextareaHeight);
  }, [adjustTextareaHeight]);

  const handleTextareaPaste = useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (event.clipboardData.files.length === 0) return;
    event.preventDefault();
  }, []);

  const persistRecording = useCallback(async (
    chunks: Blob[],
    mimeType: string,
    durationMs: number,
    transcript: string | null,
  ) => {
    try {
      const extension = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
      const blob = new File(chunks, `recording.${extension}`, { type: mimeType || "audio/webm" });
      const now = new Date();
      await addRecording({
        id: crypto.randomUUID(),
        title: generatedTitle(transcript, now),
        blob,
        createdAt: now.toISOString(),
        duration: formatDuration(durationMs),
        transcript,
        saved: false,
      });
    } catch {
      // IndexedDB may be unavailable (private mode); dictation still works.
    }
  }, []);

  const stopDictation = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    recorderRef.current?.stop();
  }, []);

  const startRecognition = useCallback(() => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor) return false;
    setVoiceError(null);
    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    finalTranscriptRef.current = draft.trim();
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalTranscriptRef.current += `${result[0].transcript} `;
        else interim += result[0].transcript;
      }
      const combined = `${finalTranscriptRef.current}${interim}`.trim();
      setDraft(combined);
      requestAnimationFrame(adjustTextareaHeight);
    };
    recognition.onerror = (event) => {
      recognitionRef.current = null;
      setVoiceState("idle");
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError("Microphone permission denied. Allow mic access and try again.");
      } else if (event.error === "no-speech") {
        setVoiceError("No speech detected. Try again.");
      } else {
        setVoiceError("Voice input is unavailable in this browser.");
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setVoiceState("idle");
    };
    try {
      recognition.start();
      recognitionRef.current = recognition;
      setVoiceState("recording");
      return true;
    } catch {
      recognitionRef.current = null;
      return false;
    }
  }, [adjustTextareaHeight, draft]);

  const transcribeAudio = useCallback(async (
    chunks: Blob[],
    mimeType: string,
    durationMs: number,
  ) => {
    if (chunks.length === 0) {
      setVoiceError("No audio captured. Try again.");
      return;
    }
    setVoiceState("transcribing");
    let transcript: string | null = null;
    try {
      const extension = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
      const file = new File(chunks, `recording.${extension}`, { type: mimeType || "audio/webm" });
      const form = new FormData();
      form.append("file", file);
      const res = await fetchWithAuth("/voice/transcribe", { method: "POST", body: form });
      if (!res.ok) {
        const { message } = await errorDetails(res);
        throw new Error(res.status === 503 ? "Voice service is unavailable. Try again shortly." : message);
      }
      const body: unknown = await res.json();
      const text = isRecord(body) && typeof body.text === "string" ? body.text.trim() : "";
      if (!text) throw new Error("No speech detected. Try again.");
      transcript = text;
      setDraft((current) => (current.trim() ? `${current} ${text}` : text));
      requestAnimationFrame(adjustTextareaHeight);
    } catch (err) {
      if (!startRecognition()) {
        setVoiceError(err instanceof Error ? err.message : "Could not transcribe audio. Try again.");
      }
    } finally {
      await persistRecording(chunks, mimeType, durationMs, transcript);
      setVoiceState("idle");
    }
  }, [adjustTextareaHeight, persistRecording, startRecognition]);

  const startRecording = useCallback(async () => {
    if (startRecognition()) return;
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("Voice input is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find(type => MediaRecorder.isTypeSupported(type)) ?? "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setVoiceState("idle");
        setVoiceError("Recording failed. Try again.");
      };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        void transcribeAudio(
          audioChunksRef.current,
          recorder.mimeType || mimeType,
          Date.now() - recordingStartedRef.current,
        );
      };
      recorderRef.current = recorder;
      recordingStartedRef.current = Date.now();
      recorder.start();
      setVoiceState("recording");
    } catch (err) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      setVoiceState("idle");
      const name = err instanceof DOMException ? err.name : "";
      setVoiceError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone permission denied. Allow mic access and try again."
          : name === "NotFoundError" || name === "DevicesNotFoundError"
            ? "No microphone found."
            : "Could not start recording. Try again.",
      );
    }
  }, [startRecognition, transcribeAudio]);

  const stopSpeaking = useCallback(() => {
    speechAudioRef.current?.pause();
    speechAudioRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeakingMessageId(null);
  }, []);

  const readAloud = useCallback(async (message: ChatMessage) => {
    if (!voiceEnabled) return;
    if (speakingMessageId === message.id) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    setSpeakingMessageId(message.id);
    setVoiceError(null);
    const finished = () => setSpeakingMessageId((current) => current === message.id ? null : current);
    const speakWithBrowser = () => {
      if (!("speechSynthesis" in window)) {
        finished();
        setVoiceError("Read aloud is unavailable in this browser.");
        return;
      }
      const utterance = new SpeechSynthesisUtterance(stripMarkdownForSpeech(message.content));
      utterance.lang = "en-US";
      utterance.onend = finished;
      utterance.onerror = () => {
        finished();
        setVoiceError("Read aloud is unavailable. Check the browser voice settings.");
      };
      window.speechSynthesis.speak(utterance);
    };
    try {
      const response = await fetchWithAuth("/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: message.content }),
      });
      if (!response.ok) throw new Error("Read aloud unavailable");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      speechAudioRef.current = audio;
      audio.onended = () => { URL.revokeObjectURL(url); finished(); };
      audio.onerror = () => { URL.revokeObjectURL(url); speakWithBrowser(); };
      await audio.play();
    } catch {
      speakWithBrowser();
    }
  }, [stopSpeaking, speakingMessageId, voiceEnabled]);

  useEffect(() => () => {
    recognitionRef.current?.stop();
    if (speechAudioRef.current) speechAudioRef.current.pause();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  const send = async (
    rawPrompt: string,
    regenerate?: { id: string; prompt: string; assistantId?: string; truncateAfter?: string; branchTo?: number },
  ) => {
    const prompt = rawPrompt.trim();
    if (!prompt || isPending || abortRef.current || disabledReason) return;

    if (prompt.length > MAX_PROMPT_LENGTH) {
      setError(`Question is too long. Keep it under ${MAX_PROMPT_LENGTH} characters.`);
      return;
    }

    const retryMessage = regenerate ?? (failedMessage?.prompt === prompt ? failedMessage : null);
    const userMessageId = retryMessage?.id ?? createMessageId();
    if (!sessionIdRef.current) {
      sessionIdRef.current = createMessageId();
      loadedSessionIdRef.current = sessionIdRef.current;
      setActiveSessionId(sessionIdRef.current);
      closePdf();
      router.replace(`${pathname}?session=${sessionIdRef.current}`, { scroll: false });
    }
    if (!retryMessage) setMessages((current) => [
      ...current,
      { id: userMessageId, role: "user", content: prompt, createdAt: new Date().toISOString() },
    ]);
    setDraft("");
    setIsMultiline(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setError(null);
    setFailedMessage(null);
    setIsPending(true);
    followLatest.current = true;
    setShowLatest(false);
    onAsked?.(prompt);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const subjectResult = subjectId
        ? await requestSubjectAnswer(
            {
              subjectId,
              prompt,
              chatId: chatIdRef.current,
              truncateAfter: retryMessage?.truncateAfter,
            },
            controller.signal,
          )
        : null;
      if (subjectResult) chatIdRef.current = subjectResult.chatId;
      const result = subjectResult ?? (await requestAnswer(prompt, controller.signal));
      const assistant: ChatMessage = {
        id: createMessageId(), role: "assistant", content: result.answer,
        citations: result.citations, grounding: result.grounding, metadata: result.metadata,
        replyToId: userMessageId, createdAt: new Date().toISOString(),
      };
      setMessages(current => {
        if (typeof retryMessage?.branchTo === "number") return [...current.slice(0, retryMessage.branchTo), assistant];
        if (retryMessage?.assistantId) {
          return current.map(message => message.id === retryMessage.assistantId ? assistant : message);
        }
        return [...current, assistant];
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      setFailedMessage({ id: userMessageId, prompt, assistantId: retryMessage?.assistantId });
      setError(
        subjectId
          ? subjectChatError(err)
          : err instanceof ApiError ? err.message : "Something went wrong while asking.",
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsPending(false);
      }
    }
  };

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (canSend) {
        void send(draft);
      }
    }
  }, [canSend, draft, send]);

  useEffect(() => {
    window.dispatchEvent(new Event("yanimed:chat-changed"));
  }, [requestedSessionId]);

  useEffect(() => {
    if (!subjectId) {
      sessionIdRef.current = null;
      loadedSessionIdRef.current = null;
      chatIdRef.current = undefined;
      queueMicrotask(() => {
        setActiveSessionId(null);
        setMessages([]);
        setLoadedThreadFor(null);
      });
      return undefined;
    }
    let cancelled = false;
    if (requestedSessionId && requestedSessionId === sessionIdRef.current &&
        loadedSessionIdRef.current === requestedSessionId) {
      return undefined;
    }
    queueMicrotask(() => setLoadedThreadFor(null));
    if (!requestedSessionId) {
      sessionIdRef.current = null;
      loadedSessionIdRef.current = null;
      chatIdRef.current = undefined;
      queueMicrotask(() => {
        if (cancelled) return;
        closePdf();
        setActiveSessionId(null);
        setMessages([]);
        setLoadedThreadFor(subjectId);
      });
      return () => { cancelled = true; };
    }
    void loadSessions(subjectId)
      .then((sessions) => {
        if (cancelled) return;
        closePdf();
        const session = sessions.find((item) => item.id === requestedSessionId);
        if (!session) {
          sessionIdRef.current = null;
          loadedSessionIdRef.current = null;
          setActiveSessionId(null);
          setMessages([]);
          chatIdRef.current = undefined;
          return;
        }
        sessionIdRef.current = session.id;
        loadedSessionIdRef.current = session.id;
        setActiveSessionId(session.id);
        chatIdRef.current = session.chatId;
        const fallback = new Date(session.updatedAt).toISOString();
        setMessages(session.messages.map(item => item.createdAt ? item : { ...item, createdAt: fallback }));
      })
      .catch(() => {
        if (cancelled) return;
        sessionIdRef.current = null;
        loadedSessionIdRef.current = null;
        setActiveSessionId(null);
        setMessages([]);
      })
      .finally(() => {
        if (!cancelled) setLoadedThreadFor(subjectId);
      });
    return () => {
      cancelled = true;
    };
  }, [subjectId, requestedSessionId, closePdf]);

  useEffect(() => {
    if (!subjectId || loadedThreadFor !== subjectId || !sessionIdRef.current || messages.length === 0) return;
    const id = sessionIdRef.current;
    void loadSessions(subjectId)
      .then((sessions) => {
        const existing = sessions.find((item) => item.id === id);
        const session: ChatSession = {
          id,
          subjectId,
          ...(chatIdRef.current ? { chatId: chatIdRef.current } : {}),
          title: existing?.title ?? sessionTitle(messages),
          messages,
          pinned: existing?.pinned ?? false,
          updatedAt: Date.now(),
        };
        return saveSession(session).then(() => {
          window.dispatchEvent(new Event("yanimed:chat-changed"));
        });
      })
      .catch(() => undefined);
  }, [subjectId, loadedThreadFor, messages]);

  useEffect(() => {
    if (!messages.length || typeof window === "undefined" || !window.location.hash) return;
    const targetId = window.location.hash.replace(/^#/, "");
    const element = document.getElementById(targetId) || document.getElementById(`msg-${targetId}`);
    if (element) {
      followLatest.current = false;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [messages]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && followLatest.current) viewport.scrollTop = viewport.scrollHeight;
  }, [messages, isPending, error]);

  useEffect(() => {
    if (!requestedMessageId || loadedThreadFor !== subjectId || messages.length === 0) return;
    const viewport = viewportRef.current;
    const target = viewport?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(requestedMessageId)}"]`);
    if (!viewport || !target) return;
    followLatest.current = false;
    setShowLatest(true);
    const delta = target.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    viewport.scrollTo({
      top: viewport.scrollTop + delta - viewport.clientHeight / 2 + target.clientHeight / 2,
      behavior: "smooth",
    });
    target.classList.add("subject-chat__message--highlight");
    const timer = window.setTimeout(() => target.classList.remove("subject-chat__message--highlight"), 1600);
    return () => window.clearTimeout(timer);
  }, [requestedMessageId, loadedThreadFor, subjectId, messages]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSend) return;
    void send(draft);
  };

  const copyMessage = async (message: ChatMessage) => {
    if (!navigator.clipboard) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(message.content);
  };

  const branchFrom = (index: number, newText?: string) => {
    if (isPending || abortRef.current || disabledReason) return;
    const target = messages[index];
    if (!target || target.role !== "user") return;
    const prompt = (newText ?? target.content).trim();
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) return;
    const changed = prompt !== target.content;
    const payload = {
      id: target.id,
      prompt,
      truncateAfter: target.createdAt,
      branchTo: index + 1,
    };
    if (changed) {
      const updated: ChatMessage = { ...target, content: prompt, createdAt: new Date().toISOString() };
      setMessages(current => [...current.slice(0, index), updated]);
    } else {
      setMessages(current => current.slice(0, index + 1));
    }
    void send(prompt, payload);
  };

  const retryUserMessage = (message: ChatMessage) => {
    const index = messages.findIndex(item => item.id === message.id);
    if (index >= 0) branchFrom(index);
  };

  const editUserMessage = (message: ChatMessage, content: string) => {
    const index = messages.findIndex(item => item.id === message.id);
    if (index >= 0) branchFrom(index, content);
  };

  const regenerateMessage = (message: ChatMessage) => {
    const index = messages.findIndex(item => item.id === message.id);
    const question = index > 0 ? messages[index - 1] : null;
    if (question && question.role === "user") branchFrom(index - 1);
  };

  const handleCitationClick = (citation: ChatCitation, index: number, citations?: ChatCitation[]) => {
    if (citations && citations.length > 0) {
      setPdfCitations(citations);
    }
    setActiveCitationIndex(index);
    setCurrentPdfPage(citation.page);
    if (citation.documentId) {
      setDocumentId(citation.documentId);
    } else {
      setDocumentId(null);
    }
    citationAnchorRef.current = (document.activeElement?.closest(".subject-chat__message") ?? null) as HTMLElement | null;
    if (!pdfOpen) {
      const viewport = viewportRef.current;
      if (viewport) savedScrollTopRef.current = viewport.scrollTop;
      setPdfOpen(true);
      setPdfExpanded(false);
    }
  };

  const handleClosePdf = () => {
    closePdf();
  };

  const handleToggleExpand = () => {
    const viewport = viewportRef.current;
    if (viewport) {
      savedScrollTopRef.current = viewport.scrollTop;
    }
    setPdfExpanded(prev => !prev);
  };

  const handlePageChange = (page: number) => {
    setCurrentPdfPage(page);
  };

  const handleZoomChange = (zoom: number) => {
    setPdfZoom(zoom);
  };

  const handleKeyDownGlobal = useCallback((e: globalThis.KeyboardEvent) => {
    if (e.key === "Escape") {
      if (pdfExpanded) {
        setPdfExpanded(false);
        e.preventDefault();
      } else if (pdfOpen) {
        handleClosePdf();
        e.preventDefault();
      }
    }
  }, [pdfOpen, pdfExpanded]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDownGlobal as EventListener);
    return () => window.removeEventListener("keydown", handleKeyDownGlobal as EventListener);
  }, [handleKeyDownGlobal]);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 860;
      if (mobile && pdfExpanded) {
        setPdfExpanded(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [pdfExpanded]);

  const hasThread = messages.length > 0;

  return (
    <div className={`subject-chat${hasThread ? " subject-chat--thread" : ""} ${pdfOpen ? " pdf-open" : ""} ${pdfExpanded ? " pdf-expanded" : ""}`} data-session-id={activeSessionId ?? undefined}>
      {(!subjectId || disabledReason) && (
        <p className="subject-chat__notice text-sm text-muted-foreground" role="note">
          {disabledReason ? "PDF not indexed · chat unavailable" : "Development preview · ungrounded · not for studying"}
        </p>
      )}
      <div className="subject-chat__left">
        <div className="subject-chat__viewport" ref={viewportRef} onScroll={(event) => {
        const element = event.currentTarget;
        const isAtBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        followLatest.current = isAtBottom;
        setShowLatest(!isAtBottom);
        const latestBtn = document.querySelector('.subject-chat__latest') as HTMLElement;
        if (latestBtn) {
          if (isAtBottom) {
            latestBtn.classList.remove('visible');
          } else {
            latestBtn.classList.add('visible');
          }
        }
      }}>
      {!hasThread && (
        <div className="subject-chat__hero">
          <img src="/images/yanimed_logo.png" alt="" width={64} height={64} />
          <h1 className="subject-chat__title">How can I help?</h1>
        </div>
      )}

      {hasThread && (
        <div className="subject-chat__thread">
          {messages.map((message) => (
            <Message key={message.id} id={`msg-${message.id}`} message={message} onCopy={copyMessage}
              onRetry={message.role === "user" ? retryUserMessage : undefined}
              onEdit={message.role === "user" ? editUserMessage : undefined}
              onReadAloud={voiceEnabled ? readAloud : undefined}
              speaking={speakingMessageId === message.id}
              onFeedback={(item, rating) => setMessages(current => current.map(entry => entry.id === item.id ? { ...entry, rating: entry.rating === rating ? null : rating } : entry))}
              onRegenerate={regenerateMessage} actionsDisabled={isPending || Boolean(disabledReason)}
              onCitationClick={handleCitationClick}
              allCitations={pdfCitations}
              activeCitationIndex={activeCitationIndex}
            />
          ))}

          {isPending && !error && (
            <ThinkingIndicator phrases={SUBJECT_ANSWER_PHRASES} />
          )}

        </div>
      )}
      </div>

      {error && (
        <div className="subject-chat__error" role="alert">
          <p>{error}</p>
          {failedMessage && (
            <button type="button" className="underline" disabled={isPending}
              onClick={() => void send(failedMessage.prompt)}>
              Retry last question
            </button>
          )}
        </div>
      )}

      <form className={`subject-chat__prompt ${isMultiline ? 'subject-chat__prompt--multiline' : ''}`} onSubmit={handleSubmit}>
      {showLatest && <button type="button" className="subject-chat__latest" onClick={() => {
        followLatest.current = true;
        setShowLatest(false);
        if (viewportRef.current) viewportRef.current.scrollTo({ top: viewportRef.current.scrollHeight, behavior: "smooth" });
      }} aria-label="Scroll to latest message">
        <ChevronDown size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>}
        <button
          type="button"
          onClick={onAddPdf}
          disabled={!onAddPdf}
          title={onAddPdf ? "Add a PDF" : "Attachments are not available yet"}
          aria-label="Add a PDF"
          className="subject-chat__icon-btn"
        >
          <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <textarea
          ref={textareaRef}
          className="subject-chat__input"
          placeholder={disabledReason ? "PDF processing unavailable" : "Ask YaniMed"}
          aria-label="Question"
          aria-describedby={disabledReason ? "chat-disabled-reason" : undefined}
          value={draft}
          maxLength={MAX_PROMPT_LENGTH}
          disabled={isPending || Boolean(disabledReason)}
          onChange={handleTextareaChange}
          onPaste={handleTextareaPaste}
          onKeyDown={handleKeyDown}
          rows={1}
        />
        {dictationEnabled ? (
          <button
            type="button"
            disabled={isPending || Boolean(disabledReason) || voiceState === "transcribing"}
            title={voiceState === "recording" ? "Stop dictation" : voiceState === "transcribing" ? "Transcribing audio" : "Voice input"}
            aria-label={voiceState === "recording" ? "Stop dictation" : "Voice input"}
            className={`subject-chat__icon-btn${voiceState === "recording" ? " subject-chat__icon-btn--recording" : ""}`}
            onClick={() => { if (voiceState === "recording") stopDictation(); else void startRecording(); }}
          >
            {voiceState === "transcribing"
              ? <Loader2 size={20} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />
              : <Mic size={20} strokeWidth={1.75} aria-hidden="true" />}
          </button>
        ) : null}
        {draft.trim().length > 0 && (
          <div className="subject-chat__send-wrapper">
            <button
              type="submit"
              disabled={!canSend}
              className="subject-chat__send-btn"
              aria-label="Send question"
            >
              <ArrowUp size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        )}
      </form>
      {voiceError && <p className="subject-chat__error" role="alert">{voiceError}</p>}
      <p className="subject-chat__disclaimer">YaniMed is AI and can make mistakes.</p>
      {disabledReason && <p id="chat-disabled-reason" className="subject-chat__notice">{disabledReason}</p>}
      </div>

      {pdfOpen && subjectId && (
        <PDFViewer
          ref={pdfContainerRef}
          citations={pdfCitations}
          activeCitationIndex={activeCitationIndex}
          onPageChange={setCurrentPdfPage}
          onClose={handleClosePdf}
          onToggleExpand={handleToggleExpand}
          isExpanded={pdfExpanded}
          currentPage={currentPdfPage}
          zoom={pdfZoom}
          onZoomChange={setPdfZoom}
          documentId={documentId ?? ''}
        />
      )}

      {pdfOpen && isMobile && (
        <div className="pdf-viewer__mobile-backdrop" onClick={handleClosePdf} aria-hidden="true" />
      )}
    </div>
  );
}