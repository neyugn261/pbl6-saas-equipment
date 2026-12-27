import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ImagePlus, Plus, X } from 'lucide-react';
import { api } from '../../../api/client';
import type { RequestDetail } from '../../../types/domain';

type Info = NonNullable<RequestDetail['infoRequest']>;
export type InfoAnswer = { itemId: string; answer?: string; files?: File[] };

export function RequestDescription({ maintenance, description, actions }: {
  maintenance: boolean; description: string; actions?: ReactNode;
}) {
  return <section className="sd-card request-description">
    <header><h2>{maintenance ? 'Nội dung bảo trì' : 'Mô tả sự cố'}</h2>{actions}</header>
    <div className="sd-card-body">
      <p className="request-overview-description">{description || 'Chưa có mô tả.'}</p>
    </div>
  </section>;
}

function InfoPhoto({ source, name, remove }: { source: File | string; name: string; remove?: () => void }) {
  const [url, setUrl] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    const blob = typeof source === 'string'
      ? api.requestsLive<Blob>(source, { responseType: 'blob' })
      : Promise.resolve(source);
    blob.then(file => {
      if (!active) return;
      objectUrl = URL.createObjectURL(file);
      setUrl(objectUrl);
    }).catch(() => { if (active) setUrl('error'); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);
  return <div className="info-photo">
    {url === 'error' ? <small>Không tải được ảnh</small> : url ? <>
      <button type="button" className="info-thumb" aria-label={'Xem ' + name} onClick={() => dialog.current?.showModal()}>
        <img src={url} alt={name} />
      </button>
      <dialog className="info-preview" ref={dialog} aria-label={name}>
        <button type="button" aria-label="Đóng ảnh" onClick={() => dialog.current?.close()}><X size={18} /></button>
        <img src={url} alt={name} />
      </dialog>
    </> : <small>Đang tải…</small>}
    {remove && <button type="button" className="info-remove" aria-label={'Bỏ ảnh ' + name} onClick={remove}><X size={15} /></button>}
  </div>;
}

export function InfoQuestions({ busy, disabled, start, send, cancel }: {
  busy: boolean; disabled: boolean; start: number;
  send: (reason: string) => void; cancel: () => void;
}) {
  const [questions, setQuestions] = useState(['']);
  const reason = questions.map(q => q.trim()).filter(Boolean).join('\n');
  return <form className="sm-request-form sm-info-form" onSubmit={event => {
    event.preventDefault();
    if (!disabled && reason && reason.length <= 2000) send(reason);
  }}>
    <fieldset disabled={busy}>
      <legend>{start > 1 ? 'Câu hỏi mới' : 'Nhập từng thông tin cần hỏi khách hàng'}</legend>
      <ol start={start}>
        {questions.map((question, index) => <li key={index}>
          <div>
            <input autoFocus={index === 0} aria-label={'Mục ' + (start + index)} maxLength={2000}
              placeholder={index === 0 ? 'Ví dụ, máy hiển thị mã lỗi gì?' : 'Nhập câu hỏi tiếp theo'}
              value={question} onChange={e => setQuestions(questions.map((q, i) => i === index ? e.target.value : q))} />
            {questions.length > 1 && <button type="button" className="info-delete" aria-label={'Xóa mục ' + (start + index)}
              onClick={() => setQuestions(questions.filter((_, i) => i !== index))}><X size={16} /></button>}
          </div>
        </li>)}
      </ol>
      {start + questions.length <= 50 && <button type="button" className="info-add" onClick={() => setQuestions([...questions, ''])}><Plus size={16} /> Thêm mục</button>}
      {reason.length > 2000 && <p role="alert">Tổng nội dung vượt quá 2.000 ký tự.</p>}
    </fieldset>
    <div className="sm-request-actions">
      <button type="submit" className="ws-button" disabled={disabled || !reason || reason.length > 2000}>{busy ? 'Đang gửi…' : 'Gửi yêu cầu bổ sung'}</button>
      <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={cancel}>Hủy</button>
    </div>
  </form>;
}

export function RequestInformation({ requestId, info, busy, onSubmit, children }: {
  requestId: string; info?: Info | null; busy?: boolean;
  onSubmit?: (answers: InfoAnswer[]) => Promise<void>; children?: ReactNode;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [error, setError] = useState('');
  const answers: InfoAnswer[] = [];
  for (const item of info?.items ?? []) {
    const answer = draft[item.id]?.trim();
    const changed = answer && answer !== item.answer;
    const selected = files[item.id];
    if (changed || selected?.length) answers.push({
      itemId: item.id, ...(changed ? { answer } : {}), ...(selected?.length ? { files: selected } : {}),
    });
  }

  function choose(item: Info['items'][number], selected: File[]) {
    const next = [...(files[item.id] ?? []), ...selected];
    if (next.length + (item.photoIds?.length ?? 0) > 3) return setError('Mỗi mục nhận tối đa 3 ảnh, gồm cả ảnh đã gửi.');
    if (selected.some(file => !['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > 5242880))
      return setError('Chọn ảnh JPG hoặc PNG, tối đa 5 MiB mỗi ảnh.');
    setError('');
    setFiles({ ...files, [item.id]: next });
  }

  return <section className="sd-card customer-info-request" aria-label="Thông tin bổ sung">
    <header>
      <h2>Thông tin bổ sung</h2>
      {info?.completedAt && <span className="info-confirmed">Đã xác nhận đủ</span>}
    </header>
    <div className="sd-card-body">
      {onSubmit && <p className="info-hint">{info?.responded
        ? 'Đã gửi phản hồi. Bạn vẫn có thể cập nhật hoặc gửi thêm ảnh.'
        : 'Trả lời những mục bạn biết bằng chữ hoặc ảnh. Có thể để trống các mục còn lại.'}</p>}
      {info && <ol>{info.items.map(item => {
        const selected = files[item.id] ?? [];
        const sent = item.photoIds ?? [];
        const count = selected.length + sent.length;
        return <li key={item.id}>
          {onSubmit ? <label>
            <strong>{item.prompt}</strong>
            <textarea id={'info-answer-' + item.id} rows={2} maxLength={5000} value={draft[item.id] ?? item.answer ?? ''}
              disabled={busy} placeholder="Nhập câu trả lời hoặc chọn ảnh bên dưới…"
              onChange={e => setDraft({ ...draft, [item.id]: e.target.value })} />
          </label> : <>
            <strong>{item.prompt}</strong>
            {item.answer ? <p>{item.answer}</p> : !count && <small>Chưa có phản hồi</small>}
          </>}
          {count > 0 && <div className="info-photos">
            {sent.map((id, index) => <InfoPhoto key={id} name={'Ảnh ' + (index + 1) + ' · ' + item.prompt}
              source={'/service-requests/' + requestId + '/info-photos/' + id} />)}
            {selected.map((file, index) => <InfoPhoto key={file.name + file.lastModified + index} name={file.name} source={file}
              remove={busy ? undefined : () => {
                setError('');
                setFiles({ ...files, [item.id]: selected.filter((_, i) => i !== index) });
              }} />)}
          </div>}
          {onSubmit && <div className="info-upload">
            {count < 3 && <label className="info-pick">
              <ImagePlus size={16} /> Thêm ảnh
              <input type="file" accept="image/jpeg,image/png" multiple disabled={busy} aria-label={'Thêm ảnh cho ' + item.prompt}
                onChange={e => {
                  const input = e.currentTarget;
                  choose(item, Array.from(input.files ?? []));
                  input.value = '';
                }} />
            </label>}
            <small>{count ? count + '/3 ảnh' : 'Tối đa 3 ảnh'} · JPG, PNG · 5 MiB/ảnh</small>
          </div>}
        </li>;
      })}</ol>}
      {error && <p role="alert" className="info-error">{error}</p>}
      {onSubmit && <footer><button type="button" className="ws-button ws-button--primary" disabled={busy || !answers.length}
        onClick={async () => {
          setError('');
          try { await onSubmit(answers); }
          catch (cause) { setError(cause instanceof Error ? cause.message : 'Không gửi được thông tin. Vui lòng thử lại.'); }
        }}>{busy ? 'Đang gửi…' : 'Gửi thông tin bổ sung'}</button></footer>}
      {children}
    </div>
  </section>;
}
