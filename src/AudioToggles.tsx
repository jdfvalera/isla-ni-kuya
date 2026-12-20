import { hasMusic, useAudioSettings } from './sounds';

/** Music and sound-effect switches for the top of the screen. */
export default function AudioToggles() {
  const { soundOn, musicOn, setSoundOn, setMusicOn } = useAudioSettings();
  return (
    <span className="audio-toggles">
      {hasMusic && (
        <button
          className={`icon-btn${musicOn ? '' : ' off'}`}
          aria-label={musicOn ? 'Turn music off' : 'Turn music on'}
          onClick={() => setMusicOn(!musicOn)}
        >
          🎵
        </button>
      )}
      <button
        className="icon-btn"
        aria-label={soundOn ? 'Turn sound effects off' : 'Turn sound effects on'}
        onClick={() => setSoundOn(!soundOn)}
      >
        {soundOn ? '🔊' : '🔇'}
      </button>
    </span>
  );
}
