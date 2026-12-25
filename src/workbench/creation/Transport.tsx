import { motions, type Motion } from './motion'

type Props = {
  motion: Motion
  seconds: number
  progress: number
  playing: boolean
  busy: boolean
  changeMotion: (motion:Motion) => void
  changeSeconds: (seconds:number) => void
  seek: (value:number) => void
  toggle: () => void
}
export function Transport(props: Props) {
  return <fieldset disabled={props.busy} className="ats-transport">
    <legend>镜头运动</legend>
    <div>{motions.map(m => <button key={m} aria-pressed={m===props.motion} onClick={() => props.changeMotion(m)}>{m}</button>)}</div>
    <label>时长<select value={props.seconds} onChange={e => props.changeSeconds(Number(e.target.value))}>
      {[2,3,5,8,10].map(n => <option key={n} value={n}>{n} 秒</option>)}
    </select></label>
    <div><button onClick={props.toggle}>{props.playing ? '暂停' : props.progress === 1 ? '重播' : '播放'}</button>
      <input aria-label="视频进度" type="range" min={0} max={1} step={.001} value={props.progress} onChange={e => props.seek(e.target.valueAsNumber)} />
      <output>{(props.seconds*props.progress).toFixed(1)} s</output>
    </div>
  </fieldset>
}
