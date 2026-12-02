import { useStore } from '../store.jsx';
import Icon from './Icon.jsx';

/** 감지 모델 상태 + 불러오기 버튼 */
export default function ModelLoader({ compact = false }) {
  const { model, loadModelFile } = useStore();
  const det = model.detector;
  return (
    <div className={`modelLoader${compact ? ' compact' : ''}`}>
      <span className={`dot ${det ? 'ok' : model.phase === 'loading' || model.phase === 'searching' ? 'wait' : 'bad'}`} />
      <span className="modelText">
        {det ? `감지 모델 준비됨 · ${det.backend} · ${det.imgsz}px` : model.message}
        {det && model.message && <em> {model.message}</em>}
      </span>
      <label className="btn ghost sm">
        <Icon name="upload" size={15} /> {det ? '모델 바꾸기' : '모델 불러오기'}
        <input type="file" accept=".onnx" hidden onChange={(e) => { loadModelFile(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    </div>
  );
}
