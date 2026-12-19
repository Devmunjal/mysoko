import { AnimatePresence, motion } from 'motion/react';
import { Plus, Send, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, fmtDate } from '../api';
import { Badge, Drawer, Field, PageHead, useToast } from '../components/ui';

export default function Support() {
  const toast = useToast();
  const [list, setList] = useState<any[]>([]);
  const [active, setActive] = useState<any | null>(null);
  const [text, setText] = useState('');
  const [compose, setCompose] = useState<{ subject: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const loadList = () => api('/partner/support/tickets').then(setList).catch(() => {});
  const open = (id: number) => api(`/partner/support/tickets/${id}`).then(setActive);
  useEffect(() => { loadList(); }, []);
  useEffect(() => { if (!active) return; const t = setInterval(() => open(active.id), 6000); return () => clearInterval(t); }, [active?.id]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 1e9, behavior: 'smooth' }); }, [active?.messages?.length]);

  const send = async () => {
    if (!text.trim()) return;
    try { setActive(await api(`/partner/support/tickets/${active.id}/messages`, { body: { body: text } })); setText(''); loadList(); } catch (e: any) { toast(e.message, true); }
  };

  return (
    <>
      <PageHead title="Help & support" sub="Chat with the My Soko team.">
        <button className="btn primary" onClick={() => setCompose({ subject: '', message: '' })}><Plus size={16} /> New request</button>
      </PageHead>
      <div className="inbox">
        <div className="card inbox-list">
          {!list.length && <div className="empty">No conversations yet.</div>}
          {list.map((t) => (
            <motion.div layout key={t.id} className={`ticket-item ${active?.id === t.id ? 'active' : ''}`} onClick={() => open(t.id)}>
              <b>{t.subject}</b>
              <div className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.last_message}</div>
              <div className="row small"><Badge v={t.status} /><span className="grow" /><span className="muted">{fmtDate(t.updated_at)}</span></div>
            </motion.div>
          ))}
        </div>
        <div className="card chat">
          {!active ? <div className="empty" style={{ margin: 'auto' }}>Select a conversation</div> : <>
            <div className="chat-head"><b className="grow">{active.subject}</b><Badge v={active.status} /></div>
            <div className="chat-body" ref={bodyRef}>
              <AnimatePresence initial={false}>
                {active.messages.map((m: any) => (
                  <motion.div key={m.id} className={`msg ${m.sender_type === 'partner' ? 'me' : 'them'}`}>
                    {m.body}<time>{m.sender_type === 'admin' ? 'My Soko team' : 'You'} · {fmtDate(m.created_at)}</time>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            {active.status !== 'closed' && <div className="chat-input">
              <input className="input" placeholder="Type a message…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
              <button className="btn primary" onClick={send}><Send size={16} /></button>
            </div>}
          </>}
        </div>
      </div>
      <Drawer open={!!compose} onClose={() => setCompose(null)} title="New support request" footer={<button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { const t = await api('/partner/support/tickets', { body: compose }); setCompose(null); setActive(t); loadList(); } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
      }}>{busy && <Loader2 size={15} className="spin" />} Send</button>}>
        {compose && <div className="form-grid">
          <Field label="Subject" full><input className="input" placeholder="e.g. Payout query, menu help" value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} /></Field>
          <Field label="Message" full><textarea className="input" value={compose.message} onChange={(e) => setCompose({ ...compose, message: e.target.value })} /></Field>
        </div>}
      </Drawer>
    </>
  );
}
