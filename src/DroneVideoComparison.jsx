import { useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'

function timeLabel(seconds) {
  const whole = Math.floor(seconds)
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export default function DroneVideoComparison({ captures }) {
  const baseline = useRef(null)
  const current = useRef(null)
  const [baselineDuration, setBaselineDuration] = useState(null)
  const [currentDuration, setCurrentDuration] = useState(null)
  const [position, setPosition] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState('')
  const ready = baselineDuration != null && currentDuration != null
  const duration = ready ? Math.min(baselineDuration, currentDuration) : 0
  const displayedTime = duration ? Math.min(position, duration) : position

  const seek = time => {
    baseline.current.currentTime = time
    current.current.currentTime = time
    setPosition(time)
  }

  const pause = () => {
    baseline.current.pause()
    current.current.pause()
    setPlaying(false)
  }

  const finish = () => {
    pause()
    if (duration > 0) seek(duration)
  }

  const togglePlayback = async () => {
    if (playing) {
      pause()
      return
    }
    setMessage('')
    if ((duration && position >= duration) || baseline.current.ended || current.current.ended) seek(0)
    else current.current.currentTime = baseline.current.currentTime
    setPlaying(true)
    try {
      await Promise.all([baseline.current.play(), current.current.play()])
    } catch (error) {
      if (error.name !== 'AbortError' && baseline.current && current.current) {
        pause()
        setMessage('Playback could not start. Try playing both videos again.')
      }
    }
  }

  const updatePosition = () => {
    const time = baseline.current.currentTime
    if (playing && duration > 0 && time >= duration) {
      finish()
      return
    }
    setPosition(time)
    const follower = current.current
    if (playing && !follower.seeking && follower.readyState >= 2 && Math.abs(follower.currentTime - time) > 0.2) {
      follower.currentTime = time
    }
  }

  const videoRefs = [baseline, current]
  const durationSetters = [setBaselineDuration, setCurrentDuration]

  return <div className="imagery-pad">
    <div className="imagery-pair">
      {captures.map((capture, index) => <figure className="imagery survey-video" key={capture.url}>
        <div className="imagery-layer">
          <video ref={videoRefs[index]} src={capture.url} aria-label={capture.label} preload="metadata" muted playsInline
            onLoadedMetadata={event => {
              const seconds = event.currentTarget.duration
              durationSetters[index](Number.isFinite(seconds) ? seconds : 0)
            }}
            onDurationChange={event => {
              const seconds = event.currentTarget.duration
              if (Number.isFinite(seconds)) durationSetters[index](seconds)
            }}
            onTimeUpdate={index === 0 ? updatePosition : undefined} onEnded={finish}
            onError={() => {
              pause()
              setFailed(true)
              setMessage('One of the videos could not be played. Use a browser-compatible MP4 or WebM export.')
            }}/>
        </div>
        <figcaption className="image-time left">{capture.label}</figcaption>
      </figure>)}
    </div>
    <div className="survey-video-controls">
      <button className="button small" type="button" disabled={!ready || failed} onClick={togglePlayback}>
        {playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? 'Pause both' : 'Play both'}
      </button>
      <input type="range" aria-label="Synchronized video timeline" aria-valuetext={timeLabel(displayedTime)}
        min="0" max={duration || 1} step="any" value={duration ? displayedTime : 0} disabled={!duration || failed}
        onChange={event => seek(Number(event.target.value))}/>
      <span className="survey-video-time">{timeLabel(displayedTime)} / {duration ? timeLabel(duration) : '—'}</span>
    </div>
    {message && <p className="error" role="alert">{message}</p>}
  </div>
}
