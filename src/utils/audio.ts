// Web Audio API + HTMLAudioElement fallback notification sound generator for real-time delivery orders
// Generates attention-grabbing alerts and chimes without requiring external MP3 assets
// Optimized for mobile browsers (Safari iOS and Chrome Android) with persistent consent & autoplay recovery

export const ALARM_UNLOCKED_STORAGE_KEY = "topfood_alarm_unlocked";

let sharedAudioCtx: AudioContext | null = null;
let sharedAlarmAudioEl: HTMLAudioElement | null = null;
let htmlAudioPrimed = false;
let htmlAudioPrimingPromise: Promise<boolean> | null = null;
let cachedAlarmWavUri: string | null = null;
let audioPlaybackBlocked = false;

type UnlockListener = (unlocked: boolean) => void;
type BlockedListener = (blocked: boolean) => void;

const unlockListeners = new Set<UnlockListener>();
const blockedListeners = new Set<BlockedListener>();

function notifyUnlockListeners(unlocked: boolean) {
  unlockListeners.forEach((listener) => {
    try {
      listener(unlocked);
    } catch {
      // ignore
    }
  });
}

function setAudioPlaybackBlocked(blocked: boolean) {
  if (audioPlaybackBlocked === blocked) return;
  audioPlaybackBlocked = blocked;
  blockedListeners.forEach((listener) => {
    try {
      listener(blocked);
    } catch {
      // ignore
    }
  });
}

/**
 * Verifica se o lojista já aceitou/desbloqueou o alarme neste navegador/dispositivo.
 */
export function hasSavedAlarmConsent(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(ALARM_UNLOCKED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Persiste o aceite do alarme no dispositivo/navegador via localStorage.
 */
export function saveAlarmConsent(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ALARM_UNLOCKED_STORAGE_KEY, "1");
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

/**
 * Gera um WAV PCM 16-bit em memória para o alarme de pedidos (fallback confiável para mobile).
 */
function buildAlarmWavDataUri(): string {
  if (cachedAlarmWavUri) return cachedAlarmWavUri;
  try {
    const sampleRate = 22050;
    const durationSec = 0.76;
    const numSamples = Math.floor(sampleRate * durationSec);
    const dataSize = numSamples * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true); // PCM
    view.setUint16(20, 1, true); // Linear PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, dataSize, true);

    const notes = [
      { freq: 783.99, start: 0.0, duration: 0.13, gain: 0.42 },
      { freq: 1046.5, start: 0.1, duration: 0.22, gain: 0.5 },
      { freq: 783.99, start: 0.3, duration: 0.13, gain: 0.42 },
      { freq: 1318.51, start: 0.4, duration: 0.32, gain: 0.55 },
    ];

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let sample = 0;

      for (let n = 0; n < notes.length; n++) {
        const note = notes[n];
        if (t >= note.start && t <= note.start + note.duration) {
          const localT = t - note.start;
          const attack = 0.015;
          const env =
            localT < attack
              ? localT / attack
              : Math.pow(0.001, (localT - attack) / Math.max(0.01, note.duration - attack));
          sample += Math.sin(2 * Math.PI * note.freq * localT) * note.gain * env;
        }
      }

      const clamped = Math.max(-0.95, Math.min(0.95, sample));
      view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
    }

    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }

    cachedAlarmWavUri = `data:audio/wav;base64,${btoa(binary)}`;
    return cachedAlarmWavUri;
  } catch {
    return "";
  }
}

/**
 * Prepara e mantém um elemento HTMLAudioElement reutilizável para tocar mesmo se Web Audio falhar no celular.
 */
export function prepareAlarmAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  try {
    if (!sharedAlarmAudioEl) {
      const uri = buildAlarmWavDataUri();
      if (!uri) return null;
      const el = new Audio(uri);
      el.preload = "auto";
      el.setAttribute("playsinline", "true");
      el.setAttribute("webkit-playsinline", "true");
      sharedAlarmAudioEl = el;
    }
    return sharedAlarmAudioEl;
  } catch {
    return null;
  }
}

function primeHtmlAlarmAudioSync(): Promise<boolean> {
  if (htmlAudioPrimed) return Promise.resolve(true);
  if (htmlAudioPrimingPromise) return htmlAudioPrimingPromise;

  const el = prepareAlarmAudioElement();
  if (!el) return Promise.resolve(false);

  try {
    el.muted = true;
    el.volume = 0;
    const playPromise = el.play();
    if (!playPromise || typeof playPromise.then !== "function") {
      el.pause();
      el.currentTime = 0;
      el.muted = false;
      el.volume = 1;
      htmlAudioPrimed = true;
      return Promise.resolve(true);
    }

    htmlAudioPrimingPromise = playPromise
      .then(() => {
        el.pause();
        el.currentTime = 0;
        el.muted = false;
        el.volume = 1;
        htmlAudioPrimed = true;
        htmlAudioPrimingPromise = null;
        return true;
      })
      .catch(() => {
        el.muted = false;
        el.volume = 1;
        htmlAudioPrimingPromise = null;
        return false;
      });

    return htmlAudioPrimingPromise;
  } catch {
    el.muted = false;
    el.volume = 1;
    return Promise.resolve(false);
  }
}

/**
 * Cria ou obtém a instância compartilhada do AudioContext.
 * Trata estados 'suspended', 'interrupted' (iOS) e 'closed' com compatibilidade webkitAudioContext.
 */
export function getAudioContext(): AudioContext | null {
  try {
    if (typeof window === "undefined") return null;
    const AudioCtxClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxClass) return null;

    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtxClass();
      sharedAudioCtx.onstatechange = () => {
        const running = sharedAudioCtx?.state === "running";
        notifyUnlockListeners(running || htmlAudioPrimed);
        if (running) {
          setAudioPlaybackBlocked(false);
        }
      };
      if (sharedAudioCtx.state === "running") {
        notifyUnlockListeners(true);
        setAudioPlaybackBlocked(false);
      }
    }
    if (sharedAudioCtx.state === "suspended" || (sharedAudioCtx.state as string) === "interrupted") {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch (err) {
    console.warn("Web Audio API não suportada ou bloqueada:", err);
    return null;
  }
}

/**
 * Verifica se o contexto de áudio ou elemento HTMLAudio já está pronto nesta sessão.
 */
export function isAudioUnlocked(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((sharedAudioCtx && sharedAudioCtx.state === "running") || htmlAudioPrimed);
}

/**
 * Indica se a última tentativa de tocar o alarme foi bloqueada pelo navegador.
 */
export function isAudioPlaybackBlocked(): boolean {
  return audioPlaybackBlocked;
}

/**
 * Permite que componentes React assinem alterações no estado de desbloqueio do áudio.
 */
export function subscribeAudioUnlock(listener: UnlockListener): () => void {
  unlockListeners.add(listener);
  listener(isAudioUnlocked());
  return () => {
    unlockListeners.delete(listener);
  };
}

/**
 * Permite que componentes React assinem quando o navegador bloqueia a reprodução automática do alarme.
 */
export function subscribeAudioPlaybackBlocked(listener: BlockedListener): () => void {
  blockedListeners.add(listener);
  listener(audioPlaybackBlocked);
  return () => {
    blockedListeners.delete(listener);
  };
}

/**
 * Desbloqueia ativamente o AudioContext e o elemento HTMLAudio em dispositivos móveis (Safari iOS e Chrome Android).
 * Executa chamadas síncronas dentro da stack do gesto para máxima compatibilidade com Safari iOS.
 */
export async function unlockAudioContext(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const ctx = getAudioContext();
    let resumePromise: Promise<void> = Promise.resolve();

    if (ctx) {
      if (ctx.state === "suspended" || (ctx.state as string) === "interrupted") {
        resumePromise = ctx.resume().catch(() => {});
      }

      // Toca um micropulso silencioso de forma síncrona na stack do evento para liberar o hardware iOS/WebKit
      try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
      } catch {
        // ignore if context still starting
      }
    }

    const htmlPrimePromise = primeHtmlAlarmAudioSync();
    const [, htmlOk] = await Promise.all([resumePromise, htmlPrimePromise]);

    const ctxRunning = Boolean(ctx && ctx.state === "running");
    const unlocked = ctxRunning || htmlOk || htmlAudioPrimed;

    notifyUnlockListeners(unlocked);
    if (unlocked) {
      setAudioPlaybackBlocked(false);
    }
    return unlocked;
  } catch (err) {
    console.warn("Não foi possível desbloquear o AudioContext:", err);
    return false;
  }
}

/**
 * Dispara um bip suave e instantâneo (0.08s) quando o usuário
 * desbloqueia/ativa o áudio manualmente, dando feedback acústico imediato.
 */
export function playAudioActivatedConfirmation(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended" || (ctx.state as string) === "interrupted") {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(1046.5, now); // C6
    gainNode.gain.setValueAtTime(0.001, now);
    gainNode.gain.linearRampToValueAtTime(0.25, now + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.08);
    setAudioPlaybackBlocked(false);
  } catch {
    // ignore
  }
}

/**
 * Registra listeners globais automáticos para manter o áudio preparado e destravado
 * no primeiro clique ou toque (pointerdown / click / touchstart) e ao retomar foco da aba.
 * Não remove os listeners permanentemente se o sistema operacional suspender o AudioContext depois.
 */
let autoUnlockSetup = false;
export function setupGlobalAutoUnlock(): void {
  if (typeof window === "undefined" || autoUnlockSetup) return;
  autoUnlockSetup = true;

  // Pré-prepara o elemento de áudio se o aceite já estiver salvo no dispositivo
  if (hasSavedAlarmConsent()) {
    prepareAlarmAudioElement();
  }

  const handleUserInteraction = () => {
    const ctxRunning = Boolean(sharedAudioCtx && sharedAudioCtx.state === "running");
    if (ctxRunning && htmlAudioPrimed && !audioPlaybackBlocked) {
      return;
    }
    void unlockAudioContext();
  };

  const handleVisibilityRestore = () => {
    if (document.visibilityState !== "visible") return;
    if (sharedAudioCtx && (sharedAudioCtx.state === "suspended" || (sharedAudioCtx.state as string) === "interrupted")) {
      sharedAudioCtx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", handleUserInteraction, { capture: true, passive: true });
  window.addEventListener("click", handleUserInteraction, { capture: true, passive: true });
  window.addEventListener("touchstart", handleUserInteraction, { capture: true, passive: true });
  window.addEventListener("touchend", handleUserInteraction, { capture: true, passive: true });
  window.addEventListener("keydown", handleUserInteraction, { capture: true, passive: true });
  document.addEventListener("visibilitychange", handleVisibilityRestore);
  window.addEventListener("focus", handleVisibilityRestore);
}

// Inicializa automaticamente no carregamento do script no cliente
if (typeof window !== "undefined") {
  setupGlobalAutoUnlock();
}

/**
 * Verifica se a rota atual do navegador pertence ao Painel do Lojista (/admin ou /painel).
 * Garante que qualquer notificação sonora de novos pedidos seja EXCLUSIVA do lojista.
 */
export function isStoreAdminRoute(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.toLowerCase();
  return path.includes("/admin") || path.includes("/painel");
}

/**
 * Utilitário seguro para execução de áudio (.play()).
 * Garante que nenhuma chamada a .play() seja executada fora do painel do lojista.
 */
export function safePlayAudio(audio?: HTMLAudioElement | null): Promise<void> | void {
  if (!isStoreAdminRoute()) {
    return;
  }
  if (audio && typeof audio.play === "function") {
    return audio.play().catch(() => {});
  }
}

async function tryPlayHtmlAlarmFallback(): Promise<boolean> {
  if (htmlAudioPrimingPromise) {
    await htmlAudioPrimingPromise.catch(() => false);
  }
  const el = prepareAlarmAudioElement();
  if (!el) return false;
  try {
    el.muted = false;
    el.volume = 1;
    el.currentTime = 0;
    await el.play();
    htmlAudioPrimed = true;
    setAudioPlaybackBlocked(false);
    notifyUnlockListeners(true);
    return true;
  } catch {
    return false;
  }
}

let lastNewOrderChimeTime = 0;

/**
 * Plays a clear 3-tone ascending melodic chime (A5 -> C#6 -> E6)
 * Indicates a new customer order has arrived in real-time.
 * RESTRICTED EXCLUSIVELY TO STORE ADMIN ROUTE.
 */
export async function playNewOrderChime(): Promise<boolean> {
  if (!isStoreAdminRoute()) {
    return false;
  }

  const nowMs = Date.now();
  if (nowMs - lastNewOrderChimeTime < 400) {
    return false;
  }

  try {
    const ctx = getAudioContext();
    if (ctx && (ctx.state === "suspended" || (ctx.state as string) === "interrupted")) {
      await ctx.resume().catch(() => {});
    }

    if (ctx && ctx.state === "running") {
      lastNewOrderChimeTime = Date.now();
      const now = ctx.currentTime;

      const notes = [
        { freq: 880, start: 0.0, duration: 0.22, gain: 0.4 },
        { freq: 1108.73, start: 0.16, duration: 0.25, gain: 0.45 },
        { freq: 1318.51, start: 0.34, duration: 0.45, gain: 0.5 },
      ];

      notes.forEach(({ freq, start, duration, gain }) => {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + start);

        gainNode.gain.setValueAtTime(0.001, now + start);
        gainNode.gain.linearRampToValueAtTime(gain, now + start + 0.03);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + start + duration);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);

        osc.start(now + start);
        osc.stop(now + start + duration);
      });

      setAudioPlaybackBlocked(false);
      return true;
    }

    const htmlOk = await tryPlayHtmlAlarmFallback();
    if (htmlOk) {
      lastNewOrderChimeTime = Date.now();
      return true;
    }

    setAudioPlaybackBlocked(true);
    return false;
  } catch (err) {
    console.warn("Could not play new order chime:", err);
    const htmlOk = await tryPlayHtmlAlarmFallback();
    if (htmlOk) {
      lastNewOrderChimeTime = Date.now();
      return true;
    }
    setAudioPlaybackBlocked(true);
    return false;
  }
}

let lastCustomerConfirmTime = 0;

/**
 * 1. Efeito sonoro curto de confirmação ("tricks" sonoro agradável) para o fluxo do cliente.
 */
export function playOrderSubmissionConfirmationSound(): void {
  const nowMs = Date.now();
  if (nowMs - lastCustomerConfirmTime < 300) {
    return;
  }
  lastCustomerConfirmTime = nowMs;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    unlockAudioContext().catch(() => {});

    const now = ctx.currentTime;

    const tones = [
      { freq: 880, start: 0.0, duration: 0.08, gain: 0.28 },
      { freq: 1318.51, start: 0.06, duration: 0.14, gain: 0.35 },
      { freq: 1760.0, start: 0.12, duration: 0.2, gain: 0.3 },
    ];

    tones.forEach(({ freq, start, duration, gain }) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);

      gainNode.gain.setValueAtTime(0.001, now + start);
      gainNode.gain.linearRampToValueAtTime(gain, now + start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + start + duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + start);
      osc.stop(now + start + duration);
    });
  } catch (err) {
    console.warn("Não foi possível tocar o som de confirmação do pedido:", err);
  }
}

let lastPendingAlarmTime = 0;

/**
 * 2. Alarme sonoro para pedidos pendentes no Painel do Lojista.
 * Tenta Web Audio API; se suspenso/bloqueado (ex.: aba em background ou F5 sem gesto), tenta HTMLAudioElement.
 * Se o navegador bloquear ambos por política de autoplay, sinaliza `audioPlaybackBlocked = true` para exibir aviso 1-toque.
 */
export async function playPendingOrderAlarm(options?: { force?: boolean }): Promise<boolean> {
  if (!isStoreAdminRoute()) {
    return false;
  }

  const nowMs = Date.now();
  if (!options?.force && nowMs - lastPendingAlarmTime < 1000) {
    return false;
  }

  try {
    const ctx = getAudioContext();
    if (ctx && (ctx.state === "suspended" || (ctx.state as string) === "interrupted")) {
      await ctx.resume().catch(() => {});
    }

    if (ctx && ctx.state === "running") {
      lastPendingAlarmTime = Date.now();
      const now = ctx.currentTime;

      const notes = [
        { freq: 783.99, start: 0.0, duration: 0.13, gain: 0.42 },
        { freq: 1046.5, start: 0.1, duration: 0.22, gain: 0.5 },
        { freq: 783.99, start: 0.3, duration: 0.13, gain: 0.42 },
        { freq: 1318.51, start: 0.4, duration: 0.3, gain: 0.55 },
      ];

      notes.forEach(({ freq, start, duration, gain }) => {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + start);

        gainNode.gain.setValueAtTime(0.001, now + start);
        gainNode.gain.linearRampToValueAtTime(gain, now + start + 0.02);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + start + duration);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);

        osc.start(now + start);
        osc.stop(now + start + duration);
      });

      setAudioPlaybackBlocked(false);
      return true;
    }

    // Fallback para HTMLAudioElement (muito eficaz em alguns dispositivos móveis e abas restauradas)
    const htmlPlayed = await tryPlayHtmlAlarmFallback();
    if (htmlPlayed) {
      lastPendingAlarmTime = Date.now();
      return true;
    }

    // Navegador bloqueou o áudio por falta de gesto recente ou aba em segundo plano
    setAudioPlaybackBlocked(true);
    return false;
  } catch (err) {
    console.warn("Não foi possível tocar o alarme de pedido pendente:", err);
    const htmlPlayed = await tryPlayHtmlAlarmFallback();
    if (htmlPlayed) {
      lastPendingAlarmTime = Date.now();
      return true;
    }
    setAudioPlaybackBlocked(true);
    return false;
  }
}

let lastStatusChimeTime = 0;

/**
 * Toca um efeito sonoro suave e agradável quando o status do pedido avança na tela do cliente.
 */
export function playOrderStatusUpdateChime(_status?: string): void {
  if (isStoreAdminRoute()) {
    return;
  }

  const nowMs = Date.now();
  if (nowMs - lastStatusChimeTime < 250) {
    return;
  }
  lastStatusChimeTime = nowMs;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    const tones = [
      { freq: 783.99, start: 0.0, duration: 0.1, gain: 0.28 },
      { freq: 1046.5, start: 0.07, duration: 0.14, gain: 0.32 },
      { freq: 1318.51, start: 0.13, duration: 0.28, gain: 0.38 },
    ];

    tones.forEach(({ freq, start, duration, gain }) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);

      gainNode.gain.setValueAtTime(0.001, now + start);
      gainNode.gain.linearRampToValueAtTime(gain, now + start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + start + duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + start);
      osc.stop(now + start + duration);
    });
  } catch (err) {
    console.warn("Não foi possível tocar o som de atualização de status:", err);
  }
}
