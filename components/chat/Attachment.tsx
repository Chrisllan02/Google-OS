import React, { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Paperclip } from 'lucide-react';
import { bridge, type GoogleChatMessage } from '../../utils/GASBridge';
import { focusRing } from './shared';

type Item = NonNullable<GoogleChatMessage['attachments']>[number];

export default function Attachment({
  message,
  attachment,
  showToast,
}: {
  message: GoogleChatMessage;
  attachment: Item;
  showToast?: (msg: string) => void;
}) {
  const isImage = Boolean(attachment.contentType?.startsWith('image/'));
  const isDrive = Boolean(attachment.driveFileId);
  const [preview, setPreview] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fetchBlob = () => bridge.downloadChatAttachment(message.spaceId, message.id, attachment.resourceName || attachment.name);
  const fetchRef = useRef(fetchBlob);
  fetchRef.current = fetchBlob;

  // Só baixa a imagem quando ela aparece na tela.
  useEffect(() => {
    if (!isImage || isDrive || !ref.current) return;
    let url = '';
    let cancelled = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      fetchRef.current().then(
        (blob) => {
          if (cancelled) return;
          url = URL.createObjectURL(blob);
          setPreview(url);
        },
        () => !cancelled && setFailed(true),
      );
    });
    observer.observe(ref.current);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [isImage, isDrive, message.id, attachment.resourceName, attachment.name]);

  const download = async () => {
    setBusy(true);
    try {
      const url = URL.createObjectURL(await fetchRef.current());
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setFailed(true);
      showToast?.(err instanceof Error ? err.message : 'Não foi possível baixar o anexo.');
    } finally {
      setBusy(false);
    }
  };

  const external = isDrive
    ? `https://drive.google.com/file/d/${encodeURIComponent(attachment.driveFileId!)}/view`
    : attachment.downloadUri;
  const chip = `inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 min-h-[30px] rounded-full border border-current/30 text-[11px] font-medium cursor-pointer ${focusRing}`;

  return (
    <div ref={ref} className="max-w-full space-y-1">
      {preview && (
        <img src={preview} alt={attachment.name} className="max-w-[280px] w-full max-h-[240px] object-cover rounded-xl" />
      )}
      {isImage && !isDrive && !preview && !failed && (
        <div className="w-40 h-24 rounded-xl bg-current/10 flex items-center justify-center">
          <Loader2 className="w-4 h-4 animate-spin opacity-60" aria-label="Carregando imagem" />
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {!isDrive && (
          <button type="button" onClick={() => void download()} disabled={busy} aria-label={`Baixar ${attachment.name}`} className={chip}>
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3 shrink-0" />}
            <span className="truncate max-w-[180px]">{attachment.name}</span>
          </button>
        )}
        {external && (isDrive || failed) && (
          <a href={external} target="_blank" rel="noopener noreferrer" className={chip}>
            <Paperclip className="w-3 h-3 shrink-0" />
            <span className="truncate max-w-[180px]">{isDrive ? attachment.name : 'Abrir no Google'}</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
          </a>
        )}
      </div>
    </div>
  );
}
