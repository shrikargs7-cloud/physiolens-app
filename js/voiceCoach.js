/**
 * Deterministic Bilingual Voice Coach (English en-IN + Hinglish hi-IN)
 * - 5 deg deadband + 300ms hysteresis confirmation
 * - Priority Arbitrator: P1 SAFETY_STOP > P2 FORM_CORRECTION > P3 REP_PRAISE
 * - 2.5s cooldown throttle + immediate flush on P1 safety alerts
 */

export const CUE_DICTIONARY = {
  SAFETY_SPINE: {
    priority: 1,
    en: 'Pause! Straighten your back immediately.',
    hi: 'Rukiye! Apni kamar seedhi kariye.',
    ttsHi: 'रुकिए! अपनी कमर सीधी करिए।',
  },
  SHLDR_L_HIGH: {
    priority: 2,
    en: 'Lower your left shoulder 10 degrees.',
    hi: 'Baayan kandha 10 degree neeche karo.',
    ttsHi: 'बायां कंधा दस डिग्री नीचे करो!',
  },
  KNEE_SHALLOW: {
    priority: 2,
    en: 'Bend your knee 15 degrees deeper.',
    hi: 'Ghutna thoda aur modo, 90 degree tak.',
    ttsHi: 'घुटना थोड़ा और मोड़ो, नब्बे डिग्री तक!',
  },
  REP_GOOD: {
    priority: 3,
    en: 'Rep complete — great form!',
    hi: 'Shabash! Rep bilkul sahi hai!',
    ttsHi: 'शाबाश! बिल्कुल सही है!',
  },
};

export class VoiceCoach {
  constructor(onEvent = () => {}) {
    this.language = 'hinglish'; // 'hinglish' | 'english'
    this.lastSpokenMs = 0;
    this.cooldownMs = 2500;
    this.activeFaultStartMs = {};
    this.onEvent = onEvent;
    this.voices = [];
    if ('speechSynthesis' in window) {
      this.voices = window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        this.voices = window.speechSynthesis.getVoices();
      };
    }
  }

  setLanguage(lang) {
    this.language = lang;
  }

  evaluateHysteresis(ruleKey, isActive, nowMs) {
    if (!isActive) {
      delete this.activeFaultStartMs[ruleKey];
      return false;
    }
    if (!this.activeFaultStartMs[ruleKey]) {
      this.activeFaultStartMs[ruleKey] = nowMs;
      return false;
    }
    return nowMs - this.activeFaultStartMs[ruleKey] >= 300; // 300ms gate
  }

  triggerRule(ruleKey, nowMs = Date.now(), customDisplay = null, forceSpeak = false) {
    const cue = CUE_DICTIONARY[ruleKey];
    if (!cue) return false;

    const isSafety = cue.priority === 1;
    if (!forceSpeak && !isSafety && nowMs - this.lastSpokenMs < this.cooldownMs) {
      return false;
    }

    const displayQuote = customDisplay || (this.language === 'hinglish' ? cue.hi : cue.en);
    const speakText = this.language === 'hinglish' ? cue.ttsHi : cue.en;
    const langTag = this.language === 'hinglish' ? 'hi-IN' : 'en-IN';

    this.lastSpokenMs = nowMs;
    this.onEvent({
      ruleKey,
      priority: cue.priority,
      displayQuote,
      language: this.language,
      isSafety,
    });

    this.speak(speakText, langTag, isSafety);
    return true;
  }

  speak(text, langTag, flush = false) {
    if (!('speechSynthesis' in window)) return;
    try {
      if (flush) {
        window.speechSynthesis.cancel();
      } else if (window.speechSynthesis.speaking) {
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = langTag;
      utter.rate = langTag === 'hi-IN' ? 0.96 : 1.02;
      const match = this.voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(langTag.slice(0, 2).toLowerCase()));
      if (match) utter.voice = match;
      window.speechSynthesis.speak(utter);
    } catch (_) {
      // Safe no-op in headless/restricted browsers
    }
  }
}
