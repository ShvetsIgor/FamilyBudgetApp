'use client';

import { useState, useRef, useEffect } from 'react';
import { Plus, Mic, Send, Camera } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { useChatTokens } from '@/features/chat/styles/useChatTokens';
import { useT } from '@/shared/hooks/useT';
import { HelpSheet } from './HelpSheet';

interface ComposerProps {
  onSend: (text: string) => void;
  /** Opens the entry form; on a phone the plus is in the header */
  onPlus?: () => void;
  /** A receipt photo picked from the camera or the library */
  onPhoto?: (file: File) => void;
  disabled?: boolean;
  /** Not sending yet, but what is being typed goes on: the app is busy with something the user did not start */
  keepTyping?: boolean;
  variant?: 'mobile' | 'desktop';
  /** Text to correct; remount with a new key to replace what is in the line */
  initialValue?: string;
  /** Offered while the empty line has the focus; a tap fills the line, it does not send */
  examples?: string[];
  /** The «?» with the input examples; on a phone it lives in Settings */
  showHelp?: boolean;
}

/** A phone may listen and never answer: iOS 27 often does after the first use. */
const VOICE_SILENCE_MS = 8_000;
/** Until it starts: the phone may be asking for permission. */
const VOICE_START_MS = 30_000;
/** The last words come after the tap that ends it. */
const VOICE_LAST_WORDS_MS = 1_500;

export function Composer({ onSend, onPlus, onPhoto, disabled, keepTyping = false, variant = 'mobile', initialValue = '', examples, showHelp = false }: ComposerProps) {
  const C = useChatTokens();
  const t = useT();
  const language = useAppSelector((s) => s.ui.language);
  const [value, setValue] = useState(initialValue);
  const [inFocus, setInFocus] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceFailed, setVoiceFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const silenceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stoppingRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Web Speech API — client-side, free, no backend required
  const speechSupported =
    typeof window !== 'undefined' &&
      Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  /** The recognizer's end is not always reported, so its state never waits for that. */
  function endVoice() {
    clearTimeout(silenceRef.current);
    clearTimeout(stoppingRef.current);
    stoppingRef.current = undefined;
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = rec.onend = rec.onerror = rec.onstart = rec.onspeechstart = null;
      try { rec.abort(); } catch { /* already over */ }
    }
    setListening(false);
  }

  useEffect(() => () => { clearTimeout(silenceRef.current); clearTimeout(stoppingRef.current); recognitionRef.current?.abort?.(); }, []);

  function toggleVoice() {
    if (disabled) return;
    if (listening) {
      clearTimeout(silenceRef.current);
      stoppingRef.current ??= setTimeout(endVoice, VOICE_LAST_WORDS_MS);
      try { recognitionRef.current?.stop(); } catch { endVoice(); }
      return;
    }
    setVoiceFailed(false);
      const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    let heard = false;
    rec.lang = language === 'ru' ? 'ru-RU' : 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
      rec.onresult = (e: any) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      clearTimeout(silenceRef.current);
      heard = true;
      setValue(text);
    };
    // Ended by a tap with nothing said: that is no failure
    const fail = () => { const asked = stoppingRef.current !== undefined; endVoice(); setVoiceFailed(!asked); };
    rec.onstart = () => {
      clearTimeout(silenceRef.current);
      silenceRef.current = setTimeout(fail, VOICE_SILENCE_MS);
    };
    rec.onspeechstart = () => clearTimeout(silenceRef.current);
    rec.onend = () => {
      if (!heard) { fail(); return; }
      endVoice();
      inputRef.current?.focus();
    };
    rec.onerror = fail;
    recognitionRef.current = rec;
    setListening(true);
    silenceRef.current = setTimeout(fail, VOICE_START_MS);
    try { rec.start(); } catch { fail(); }
  }

  function handleSend() {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    if (listening) endVoice(); // or the last words would come back into the empty line
    onSend(trimmed);
    setValue('');
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const focused = value.length > 0;
  const isDesktop = variant === 'desktop';

  const micButton = (
    <button
      type="button"
      onClick={toggleVoice}
      disabled={!speechSupported || disabled}
      aria-label={speechSupported ? t('chat.composer.voice') : t('chat.composer.voiceUnsupported')}
      title={speechSupported ? t('chat.composer.voice') : t('chat.composer.voiceUnsupported')}
      className="fb-touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-all active:scale-95 disabled:opacity-35"
      style={{
        color: listening ? '#fff' : C.sub,
        background: listening ? 'hsl(var(--destructive))' : 'transparent',
      }}
    >
      <Mic size={22} strokeWidth={2} className={listening ? 'animate-pulse' : ''} />
    </button>
  );

  return (
    <div className="shrink-0" style={{ background: C.bg }}>
      {examples && inFocus && !focused && !disabled && (
        <div className="flex flex-wrap gap-2 px-3 pt-2">
          {examples.map((example) => (
            <button
              key={example}
              type="button"
              // Keeps the focus, and with it the keyboard, in the line
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { setValue(example); inputRef.current?.focus(); }}
              className="min-h-11 rounded-full border border-border bg-card px-3.5 text-[13px] font-semibold active:opacity-70"
            >
              {example}
            </button>
          ))}
        </div>
      )}
      {voiceFailed && <p role="status" className="px-4 pt-2 text-[13px] text-muted-foreground">{t('chat.composer.voiceFailed')}</p>}
      <div
        className="flex items-center gap-2 px-3 pt-2.5"
        style={{
          borderTop: `1px solid ${C.hairline}`,
          paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)',
        }}
      >
        {onPlus && (
          <button
            type="button"
            className="fb-touch-target flex h-11 w-11 items-center justify-center rounded-xl transition-colors active:opacity-60"
            style={{ color: C.sub }}
            onClick={onPlus}
            aria-label={t('topbar.addTransaction')}
          >
            <Plus size={22} strokeWidth={2.2} />
          </button>
        )}

        <div
          className="fb-composer-pill flex min-w-0 flex-1 items-center gap-2 transition-all"
          style={{
            background: C.card,
            borderRadius: isDesktop ? 14 : 22,
            padding: '9px 14px',
            border: `1.5px solid ${listening ? 'hsl(var(--destructive))' : focused ? C.primary : C.hairline}`,
            minHeight: 48,
            boxShadow: focused && !listening ? `0 0 0 4px ${C.primary}18` : 'none',
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => { setValue(e.target.value); setVoiceFailed(false); }}
            onKeyDown={handleKey}
            onFocus={() => setInFocus(true)}
            onBlur={() => setInFocus(false)}
            placeholder={listening ? t('chat.composer.listening') : t('chat.composer.placeholder')}
            disabled={disabled && !keepTyping}
            // min-w-0: an <input> never shrinks below its intrinsic ~20ch width
            // otherwise, and the row pushed the send button off a phone screen
            className="min-w-0 flex-1 bg-transparent text-[14.5px] font-bold outline-hidden"
            style={{ color: C.fg }}
          />
          {/* A photo is sent from an empty composer; while typing the text needs the room */}
          {onPhoto && !focused && (
            <>
              {/* No `capture`: iOS then offers both the camera and the photo library */}
              <input
                ref={photoRef}
                type="file"
                accept="image/*"
                className="hidden"
                data-testid="receipt-photo-input"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file && !disabled) onPhoto(file);
                }}
              />
              <button
                type="button"
                onClick={() => photoRef.current?.click()}
                disabled={disabled}
                className="fb-touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 disabled:opacity-35"
                style={{ color: C.sub }}
                aria-label={t('chat.composer.receipt')}
                title={t('chat.composer.receipt')}
              >
                <Camera size={19} strokeWidth={2.1} />
              </button>
            </>
          )}
          {showHelp && <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="fb-touch-target -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xs font-black transition-all active:scale-90"
            style={{ background: C.hairline, color: C.sub }}
            aria-label={t('chat.composer.help')}
          >
            ?
          </button>}
        </div>

        {listening ? micButton : focused ? (
          <button
            type="button"
            onClick={handleSend}
            disabled={disabled}
            className="fb-touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-0 transition-all active:scale-95 disabled:opacity-50"
            style={{
              background: `linear-gradient(135deg, ${C.primary}, ${C.primaryDeep})`,
              boxShadow: `0 6px 14px ${C.primaryDeep}55`,
            }}
            aria-label={t('chat.composer.send')}
          >
            <Send size={18} color="white" strokeWidth={2.6} />
          </button>
        ) : micButton}
      </div>

      {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
