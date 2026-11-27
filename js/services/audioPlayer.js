/**
 * audioPlayer.js
 *
 * Reproduce fragmentos musicales reales de 30 segundos usando la API pública
 * de iTunes Search (country=AR) mediante JSONP para evitar bloqueos CORS en
 * desarrollo local. Si falla la red, usa un sintetizador Web Audio de respaldo.
 */

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';

function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function fetchItunesJsonp(searchTerm) {
  return new Promise((resolve, reject) => {
    const callbackName = `__cruzaItunesCb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const script = document.createElement('script');

    const timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error('Tiempo de espera agotado al consultar iTunes'));
    }, 6000);

    function cleanup() {
      clearTimeout(timeoutId);
      delete window[callbackName];
      script.remove();
    }

    window[callbackName] = (data) => {
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      cleanup();
      reject(new Error('No se pudo conectar con iTunes Search'));
    };

    const params = new URLSearchParams({
      term: searchTerm,
      country: 'AR',
      media: 'music',
      entity: 'song',
      limit: '6',
      callback: callbackName,
    });

    script.src = `${ITUNES_SEARCH_URL}?${params.toString()}`;
    document.head.append(script);
  });
}

export class ChallengeAudioPlayer {
  constructor({ challengeWords = [], onStateChange }) {
    this.onStateChange = onStateChange;
    this.challengeWordsById = new Map(challengeWords.map((w) => [w.id, w]));
    this.audio = new Audio();
    this.playingWordId = null;
    this.loadingWordId = null;
    this.trackCache = new Map();
    this.audioContext = null;
    this.fallbackTimer = null;

    this.audio.addEventListener('ended', () => this.stop());
    this.audio.addEventListener('pause', () => {
      if (!this.fallbackTimer && this.loadingWordId === null) {
        this.playingWordId = null;
        this.#notify();
      }
    });
  }

  getCachedTrack(wordId) {
    return this.trackCache.get(wordId) ?? null;
  }

  getChallengeWord(wordId) {
    return this.challengeWordsById.get(wordId) ?? null;
  }

  toggle(word) {
    if (!word) return;
    if (this.playingWordId === word.id || this.loadingWordId === word.id) {
      this.stop();
      return;
    }
    this.play(word);
  }

  async play(word) {
    this.stop();
    this.loadingWordId = word.id;
    this.#notify();

    const fullWord = this.challengeWordsById.get(word.id) ?? word;

    try {
      if (fullWord.audio?.src?.startsWith('http')) {
        await this.#playUrl(word.id, fullWord.audio.src);
        return;
      }

      const track = await this.#resolveItunesTrack(word, fullWord);
      if (this.loadingWordId !== word.id) return;

      if (track?.previewUrl) {
        await this.#playUrl(word.id, track.previewUrl);
        return;
      }
    } catch (error) {
      console.warn('[CRUZA Audio] Usando respaldo sintetizado:', error.message);
    }

    if (this.loadingWordId === word.id) {
      this.loadingWordId = null;
      this.playingWordId = word.id;
      this.#notify();
      this.#playSynthPreview(word.id);
    }
  }

  stop() {
    this.audio.pause();
    this.audio.currentTime = 0;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    this.loadingWordId = null;
    this.playingWordId = null;
    this.#notify();
  }

  async #playUrl(wordId, url) {
    this.audio.src = url;
    await this.audio.play();
    this.loadingWordId = null;
    this.playingWordId = wordId;
    this.#notify();
  }

  async #resolveItunesTrack(boardWord, fullWord) {
    if (this.trackCache.has(boardWord.id)) {
      return this.trackCache.get(boardWord.id);
    }

    const searchTerm =
      fullWord.audio?.query ||
      boardWord.audio?.query ||
      fullWord.solutionLabel ||
      boardWord.solutionLabel ||
      fullWord.answer ||
      boardWord.answer;

    if (!searchTerm) {
      console.warn('[CRUZA Audio] Palabra sin término de búsqueda:', boardWord);
      return null;
    }

    const data = await fetchItunesJsonp(searchTerm);
    const results = (data?.results ?? []).filter((item) => Boolean(item.previewUrl));
    if (results.length === 0) return null;

    const expected = normalizeText(fullWord.solutionLabel || fullWord.answer || searchTerm);
    const bestMatch =
      results.find((item) => normalizeText(item.artistName).includes(expected)) ??
      results.find((item) => normalizeText(item.trackName).includes(expected)) ??
      results[0];

    const trackInfo = {
      previewUrl: bestMatch.previewUrl,
      trackName: bestMatch.trackName,
      artistName: bestMatch.artistName,
      artworkUrl: bestMatch.artworkUrl100 ?? null,
    };

    this.trackCache.set(boardWord.id, trackInfo);
    return trackInfo;
  }

  #notify() {
    this.onStateChange({
      playingWordId: this.playingWordId,
      loadingWordId: this.loadingWordId,
    });
  }

  #playSynthPreview(seedId) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.audioContext) {
      this.audioContext = new AudioCtx();
    }
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }

    const progressions = [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [293.66, 369.99, 440.0, 523.25],
      [196.0, 246.94, 293.66, 349.23],
      [246.94, 311.13, 369.99, 440.0],
    ];
    const notes = progressions[(seedId - 1) % progressions.length];
    const now = this.audioContext.currentTime;

    notes.forEach((freq, idx) => {
      const osc = this.audioContext.createOscillator();
      const gain = this.audioContext.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.35);

      gain.gain.setValueAtTime(0.001, now + idx * 0.35);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.35 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.35 + 0.65);

      osc.connect(gain);
      gain.connect(this.audioContext.destination);
      osc.start(now + idx * 0.35);
      osc.stop(now + idx * 0.35 + 0.7);
    });

    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      this.stop();
    }, 2100);
  }
}