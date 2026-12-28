import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Mic, MicOff, Play, Sparkles, Trophy, Volume2, VolumeX } from 'lucide-react';
type Obj = Record<string, any>;
type SpeechResultLike = { 0: { transcript: string }, isFinal: boolean };
type SpeechEventLike = { resultIndex: number, results: ArrayLike<SpeechResultLike> };
type SpeechRecognitionLike = {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((event: SpeechEventLike) => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechRecognitionWindow = Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
};
const labels: Record<string, string> = { accuracy: 'Technical / factual accuracy', relevance: 'Relevance to question', depth: 'Depth and completeness', clarity: 'Clarity and structure' };
const QUESTION_TIME_LIMIT_SECONDS = 90;
function formatClock(seconds: number) {
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
export default function InterviewPractice({ cid, job, consent, api }: { cid: number, job: string, consent: boolean, api: (path: string, method?: string, body?: any) => Promise<any> }) {
    const [session, setSession] = useState<Obj | null>(null), [answer, setAnswer] = useState(''), [index, setIndex] = useState(0), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('');
    const [listening, setListening] = useState(false), [voiceError, setVoiceError] = useState(''), [voiceLanguage, setVoiceLanguage] = useState('en-IN'), [speaking, setSpeaking] = useState(false), [speechError, setSpeechError] = useState(''), [speechNotice, setSpeechNotice] = useState(''), [speechVoices, setSpeechVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [timerNow, setTimerNow] = useState(() => Date.now());
    const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
    const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
    const timerElapsedRef = useRef<Record<string, number>>({});
    const timerRunningSinceRef = useRef<Record<string, number>>({});
    useEffect(() => { let active = true; setLoading(true); api(`/m4/interview/${cid}/${encodeURIComponent(job)}`).then(v => { if (active) { setSession(v); setIndex(v ? Math.min(v.answers.length, 4) : 0) } }).catch(e => { if (active) setError(String(e)) }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [cid, job]);
    useEffect(() => () => {
        const recognition = recognitionRef.current;
        if (recognition) {
            recognition.onend = null;
            recognition.onerror = null;
            recognition.onresult = null;
            recognition.stop();
        }
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    }, []);
    useEffect(() => {
        if (!('speechSynthesis' in window)) return;
        const synthesis = window.speechSynthesis;
        const refreshVoices = () => setSpeechVoices(synthesis.getVoices());
        refreshVoices();
        synthesis.addEventListener('voiceschanged', refreshVoices);
        return () => synthesis.removeEventListener('voiceschanged', refreshVoices);
    }, []);
    function stopVoiceInput() {
        recognitionRef.current?.stop();
        recognitionRef.current = null;
        setListening(false);
    }
    function startVoiceInput() {
        const speechWindow = window as SpeechRecognitionWindow;
        const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            setVoiceError('Voice dictation is not supported in this browser. Try Chrome or Edge, or type your answer.');
            return;
        }
        stopQuestionAudio();
        setVoiceError('');
        const recognition = new SpeechRecognition();
        recognition.lang = voiceLanguage;
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.onresult = event => {
            let transcript = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                if (event.results[i].isFinal) transcript += event.results[i][0].transcript;
            }
            if (transcript.trim()) {
                setAnswer(current => `${current}${current.trim() ? ' ' : ''}${transcript.trim()}`.slice(0, 6000));
            }
        };
        recognition.onerror = event => {
            const messages: Record<string, string> = {
                'not-allowed': 'Microphone access is blocked. Allow microphone access in your browser settings.',
                'service-not-allowed': 'The browser speech service is unavailable.',
                'no-speech': 'No speech detected. Tap the microphone and try again.',
                'audio-capture': 'No microphone was found. Check your microphone connection.'
            };
            setVoiceError(messages[event.error] || 'Voice dictation could not start. Try again or type your answer.');
            setListening(false);
        };
        recognition.onend = () => {
            recognitionRef.current = null;
            setListening(false);
        };
        recognitionRef.current = recognition;
        try {
            recognition.start();
            setListening(true);
        } catch (e) {
            recognitionRef.current = null;
            setVoiceError(e instanceof Error ? e.message : 'Voice dictation could not start. Try again.');
        }
    }
    async function run(action: string) {
        stopVoiceInput();
        stopQuestionAudio();
        setBusy(true);
        setError('');
        try {
            const v = await api('/m4/interview/' + action, 'POST', { candidate_id: cid, job_id: job, consent, message: action === 'answer' ? answer : '', ...(action === 'answer' ? { session_id: session!.session_id, question_index: index } : {}) });
            setSession(v);
            setAnswer('');
            if (action === 'start') setIndex(0);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    }
    const q = session?.questions[index], feedback = session?.answers[index];
    useEffect(() => {
        if (!session || !q || feedback || busy || speaking) return;
        const key = `${session.session_id}:${index}`;
        if (timerElapsedRef.current[key] === undefined) timerElapsedRef.current[key] = 0;
        timerRunningSinceRef.current[key] = Date.now();
        setTimerNow(Date.now());
        const interval = window.setInterval(() => setTimerNow(Date.now()), 1000);
        return () => {
            window.clearInterval(interval);
            const runningSince = timerRunningSinceRef.current[key];
            if (runningSince !== undefined) {
                timerElapsedRef.current[key] += Date.now() - runningSince;
                delete timerRunningSinceRef.current[key];
            }
        };
    }, [session?.session_id, index, feedback, busy, speaking]);
    const rubricSummary = session?.complete ? Object.entries(labels).map(([key, label]) => {
        const max = Number(session.answers[0]?.rubric?.[key]) || 0;
        const scores = session.answers.map((entry: Obj) => entry.scores?.[key]).filter((value: unknown): value is number => typeof value === 'number' && Number.isFinite(value));
        const average = scores.length ? scores.reduce((sum: number, value: number) => sum + value, 0) / scores.length : 0;
        return { key, label, max, average, ratio: max ? average / max : 0 };
    }) : [];
    const strongestSkill = [...rubricSummary].sort((a, b) => b.ratio - a.ratio)[0];
    const focusSkill = [...rubricSummary].sort((a, b) => a.ratio - b.ratio)[0];
    const timerKey = session ? `${session.session_id}:${index}` : '';
    const elapsedMilliseconds = timerElapsedRef.current[timerKey] || 0;
    const runningSince = timerRunningSinceRef.current[timerKey];
    const elapsedSeconds = Math.floor((elapsedMilliseconds + (runningSince ? timerNow - runningSince : 0)) / 1000);
    const timerRemaining = Math.max(0, QUESTION_TIME_LIMIT_SECONDS - elapsedSeconds);
    const timerOvertime = Math.max(0, elapsedSeconds - QUESTION_TIME_LIMIT_SECONDS);
    const timerProgress = Math.round(timerRemaining / QUESTION_TIME_LIMIT_SECONDS * 100);
    function stopQuestionAudio() {
        const utterance = utteranceRef.current;
        if (utterance) {
            utterance.onend = null;
            utterance.onerror = null;
        }
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
        utteranceRef.current = null;
        setSpeaking(false);
    }
    function speakQuestion() {
        if (!q) return;
        if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
            setSpeechError('Question audio is not supported in this browser. You can still read the question on screen.');
            return;
        }
        const synthesis = window.speechSynthesis;
        const availableVoices = synthesis.getVoices();
        const voices = availableVoices.length ? availableVoices : speechVoices;
        if (!voices.length) {
            setSpeechError('No text-to-speech voices are available. Install a voice in Windows Settings → Time & language → Speech, then refresh this page.');
            return;
        }
        const requestedLanguage = voiceLanguage.toLowerCase();
        const languageCode = requestedLanguage.split('-')[0];
        const languageVoice = voices.find(voice => voice.lang.toLowerCase() === requestedLanguage)
            || voices.find(voice => voice.lang.toLowerCase().split('-')[0] === languageCode);
        const selectedVoice = languageVoice || voices.find(voice => voice.default) || voices[0];
        stopVoiceInput();
        stopQuestionAudio();
        setSpeechError('');
        setSpeechNotice(languageVoice ? '' : `No ${voiceLanguage} voice is installed; using ${selectedVoice.name} (${selectedVoice.lang}).`);
        const utterance = new SpeechSynthesisUtterance(q.question);
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang;
        utterance.rate = 0.95;
        utterance.onend = () => {
            if (utteranceRef.current === utterance) {
                utteranceRef.current = null;
                setSpeaking(false);
            }
        };
        utterance.onerror = event => {
            if (utteranceRef.current === utterance) {
                utteranceRef.current = null;
                setSpeaking(false);
                const messages: Record<string, string> = {
                    'language-unavailable': `No ${selectedVoice.lang} speech voice is available. Install a Windows speech voice, then refresh this page.`,
                    'voice-unavailable': `The ${selectedVoice.name} voice is unavailable. Choose another voice in Windows settings.`,
                    'audio-hardware': 'The audio device could not play speech. Check your speaker or headphone output.',
                    'synthesis-failed': 'The system speech service failed. Try another installed voice or restart the browser.'
                };
                setSpeechError(messages[event.error] || `Speech playback failed (${event.error}). Try another installed voice or read the question on screen.`);
            }
        };
        utteranceRef.current = utterance;
        try {
            synthesis.speak(utterance);
            setSpeaking(true);
        } catch {
            utteranceRef.current = null;
            setSpeaking(false);
            setSpeechError('Could not play the spoken question. Try again or read it on screen.');
        }
    }
    return <section className="practice-panel">
        <div className="practice-hero">
            <div className="practice-hero-copy">
                <span className="practice-kicker"><Sparkles size={14} /> YOUR PERSONAL AI COACH</span>
                <h2>Walk into your next interview ready.</h2>
                <p>Practice role-specific questions, get instant feedback, and turn every answer into a stronger one.</p>
                <button disabled={!consent || busy || loading} onClick={() => { if (!session || confirm('Start a new interview? Your current session will be replaced in this view.')) run('start') }}>
                    <Play size={16} fill="currentColor" /> {session ? 'Start a fresh session' : 'Start mock interview'} <ArrowRight size={16} />
                </button>
                {!consent && <small className="practice-consent-hint">Allow profile context above to start your practice.</small>}
            </div>
            <div className="practice-hero-art" aria-hidden="true">
                <div className="practice-orbit practice-orbit-outer" />
                <div className="practice-orbit practice-orbit-inner" />
                <div className="practice-orb"><Sparkles size={34} /></div>
                <div className="practice-float-card"><span>YOUR PRACTICE PLAN</span><strong>5 questions</strong><small>Built around your role</small></div>
                <div className="practice-float-dot">AI</div>
            </div>
            <div className="practice-hero-foot">
                <span><b>05</b> role-based questions</span><span><b>04</b> feedback dimensions</span><span><b>∞</b> room to improve</span>
            </div>
        </div>

        <div className="practice-heading">
            <div><div className="eyebrow">INTERACTIVE MOCK INTERVIEW</div><h3>Practice, answer, improve</h3></div>
            <span className="practice-feedback-note">Practice feedback only · not a hiring decision</span>
        </div>
        {loading && <p role="status">Loading interview session…</p>}
        {error && <div className="error" role="alert">{error}</div>}
        {busy && <p className="practice-loading" role="status"><span className="spinner" />{session ? 'Your coach is reviewing your answer…' : 'Building your role-specific interview…'}</p>}
        {session && q && <>
            <div className="practice-progress-head"><div><span className="practice-live-dot" />{session.complete ? 'SESSION COMPLETE' : 'YOUR INTERVIEW IS IN PROGRESS'}</div><strong>{session.answers.length} <small>/ 5 answered</small></strong></div>
            <progress className="practice-progress" max={5} value={session.answers.length} aria-label={`${session.answers.length} of 5 questions answered`} />
            <div className="practice-stats">
                <div><small>{session.complete ? 'Final average' : 'Running average'}</small><strong>{session.average === null ? '—' : session.average + ' / 100'}</strong></div>
                <div><small>Feedback on</small><strong>4 key skills</strong></div>
            </div>
            <div className="practice-steps" aria-label="Interview questions">
                {session.questions.map((x: Obj, i: number) => <button key={i} className={`practice-step ${index === i ? 'is-current' : ''} ${session.answers[i] ? 'is-complete' : ''}`} disabled={busy || listening || i > session.answers.length} onClick={() => { stopQuestionAudio(); setIndex(i); setAnswer('') }} aria-label={`Question ${i + 1}${session.answers[i] ? ', answered' : ''}`} aria-current={index === i ? 'step' : undefined}>
                    <span>{session.answers[i] ? <Check size={15} /> : `0${i + 1}`}</span><small>Q{i + 1}</small>
                </button>)}
            </div>
            <div className="practice-question-card">
                <div className="practice-question-meta">
                    <span className="practice-question-number">QUESTION {String(index + 1).padStart(2, '0')} <i>/ 05</i></span>
                    <div className="practice-question-actions">
                        <label className="practice-language-picker"><span>Voice language</span><select value={voiceLanguage} disabled={speaking || listening} onChange={e => setVoiceLanguage(e.target.value)} aria-label="Voice language"><option value="en-IN">English (India)</option><option value="hi-IN">Hindi (India)</option></select></label>
                        <button type="button" className={`practice-speak-button ${speaking ? 'is-speaking' : ''}`} onClick={speaking ? stopQuestionAudio : speakQuestion} aria-pressed={speaking} aria-label={speaking ? 'Stop spoken question' : 'Read question aloud'}>
                            {speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}{speaking ? 'Stop audio' : 'Hear question'}
                        </button>
                        <span className="provenance">{q.category}</span>
                    </div>
                </div>
                {speechError && <p className="practice-voice-error" role="alert">{speechError}</p>}
                {speechNotice && <p className="practice-speech-notice" role="status">{speechNotice}</p>}
                <h3>{q.question}</h3>
                {!feedback && <div className={`practice-question-timer ${timerOvertime > 0 ? 'is-overtime' : timerRemaining <= 15 ? 'is-urgent' : ''}`} role="timer" aria-label={timerOvertime > 0 ? `Overtime ${formatClock(timerOvertime)}` : `${formatClock(timerRemaining)} remaining`} aria-live="off">
                    <div className="practice-timer-ring" style={{ background: `conic-gradient(currentColor ${timerProgress}%, var(--line) 0)` }}><strong>{timerOvertime > 0 ? `+${formatClock(timerOvertime)}` : formatClock(timerRemaining)}</strong></div>
                    <div className="practice-timer-copy"><small>{timerOvertime > 0 ? 'OVERTIME' : 'TIME LEFT'}</small><b>{timerOvertime > 0 ? 'Take the time you need' : '90 seconds per question'}</b><span>Your answer will not auto-submit.</span></div>
                </div>}
                {!feedback && <details className="practice-hint"><summary>Need a hint? <span>Tap to reveal</span></summary><p>{q.guidance}</p></details>}
                {feedback ? <>
                    <div className="practice-score"><div className="practice-score-icon"><Trophy size={20} /></div><strong>{feedback.score}<small>/100</small></strong><span><b>Your practice score</b><small>Room to grow, one answer at a time</small></span></div>
                    <div className="practice-rubric-list">{Object.entries(feedback.rubric as Record<string, number>).map(([k, max]) => <div className="practice-rubric" key={k}><span>{labels[k]}</span><progress value={feedback.scores[k]} max={max} /><b>{feedback.scores[k]}<small>/{max}</small></b></div>)}</div>
                    <div className="practice-feedback-grid">
                        <div><h4>What went well</h4><p>{feedback.strengths}</p></div>
                        <div><h4>What to improve</h4><p>{feedback.improvements}</p></div>
                    </div>
                    <details className="practice-answer-details"><summary>Review your answer</summary><div className="studio-text">{feedback.answer}</div></details>
                    <details className="practice-answer-details"><summary>See a suggested model answer</summary><div className="studio-text">{feedback.model_answer}</div></details>
                    {index < 4 && <button className="practice-next" disabled={busy || listening} onClick={() => { setIndex(index + 1); setAnswer('') }}>Next question <ArrowRight size={16} /></button>}
                </> : <form className="practice-answer-form" onSubmit={e => { e.preventDefault(); run('answer') }}>
                    <label htmlFor="practice-answer">Your answer <small>Answer as if you were speaking to the interviewer</small></label>
                    <textarea id="practice-answer" rows={6} maxLength={6000} value={answer} disabled={busy} onChange={e => setAnswer(e.target.value)} placeholder="Take a breath, structure your thoughts, and type your answer here…" />
                    <div className="practice-voice-controls">
                        <button type="button" className={`practice-mic-button ${listening ? 'is-listening' : ''}`} disabled={busy} onClick={listening ? stopVoiceInput : startVoiceInput} aria-pressed={listening}>
                            {listening ? <MicOff size={16} /> : <Mic size={16} />}{listening ? 'Stop dictation' : 'Answer by voice'}
                        </button>
                    </div>
                    {listening && <p className="practice-voice-status" role="status">Listening… speak clearly, then tap Stop dictation. Your transcript will appear above.</p>}
                    {voiceError && <p className="practice-voice-error" role="alert">{voiceError}</p>}
                    <p className="practice-voice-note">Voice dictation uses your browser’s speech service. The recognized text is sent for AI feedback when you submit your answer.</p>
                    <div className="practice-submit-row"><span>{answer.length.toLocaleString()} / 6,000 characters</span><button disabled={busy || listening || !consent || !answer.trim()}>Submit answer <ArrowRight size={16} /></button></div>
                </form>}
            </div>
            {session.complete && <section className="practice-final-card" aria-labelledby="practice-final-title">
                <div className="practice-final-heading">
            <div className="practice-final-trophy"><Trophy size={22} /></div>
            <div><span>INTERVIEW COMPLETE</span><h3 id="practice-final-title">Your scorecard</h3><p>A snapshot of your performance across all five answers.</p></div>
            <div className="practice-final-average"><strong>{session.average}</strong><small>average / 100</small></div>
                </div>
                <div className="practice-final-skills">
            {rubricSummary.map(skill => <div className="practice-final-skill" key={skill.key}>
                <div><span>{skill.label}</span><b>{skill.average.toFixed(1)}<small> / {skill.max}</small></b></div>
                <div className="practice-final-meter" role="img" aria-label={`${skill.label}: ${skill.average.toFixed(1)} out of ${skill.max}`}><span style={{ width: `${Math.round(skill.ratio * 100)}%` }} /></div>
            </div>)}
                </div>
                {strongestSkill && focusSkill && <div className="practice-final-insights">
            <div><small>Standout strength</small><strong>{strongestSkill.label}</strong><span>{strongestSkill.average.toFixed(1)} / {strongestSkill.max} average</span></div>
            <div><small>Next growth area</small><strong>{focusSkill.label}</strong><span>{focusSkill.average.toFixed(1)} / {focusSkill.max} average</span></div>
                </div>}
                <p className="practice-final-note">Review Question {session.answers.reduce((a: Obj, b: Obj) => a.score <= b.score ? a : b).question_index + 1} and its improvement notes before your next practice.</p>
            </section>}
        </>}
    </section>
}
