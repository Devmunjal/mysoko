import { AnimatePresence, motion } from 'motion/react';
import { Send, CheckCircle2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDate } from '../api';
import type { Me } from '../App';
import { Badge, PageHead, Tabs, useToast } from '../components/ui';

const QUICK = ['Namaste! Hum aapki madad ke liye yahan hain 🙏', 'Sorry for the delay — rider 10 min mein pahunch jayega.', 'Refund initiate ho gaya hai, 3–5 din mein aa jayega.', 'Aapka issue resolve ho gaya hai. Kuch aur madad chahiye?'];

export default function SupportPage({ me }: { me: Me }) {
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [who, setWho] = useState('');
  const [list, setList] = useState<any[]>([]);
  const [active, setActive] = useState<any | null>(null);
  const [text, setText] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(() => api(`/admin/tickets?status=${status}&opener_type=${who}`).then(setList).catch(() => {}), [status, who]);
  useEffect(() => { loadList(); const t = setInterval(loadList, 10000); return () => clearInterval(t); }, [loadList]);
  const openTicket = (id: number) => api(`/admin/tickets/${id}`).then(setActive);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => openTicket(active.id), 6000);
    return () => clearInterval(t);
  }, [active?.id]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 1e9, behavior: 'smooth' }); }, [active?.messages?.length]);

  const send = async () => {
    if (!text.trim()) return;
    try {
      setActive(await api(`/admin/tickets/${active.id}/messages`, { body: { body: text } }));
      setText('');
      loadList();
    } catch (e: any) { toast(e.message, true); }
  };
  const setTicketStatus = async (s: string, priority?: string) => {
    try { setActive(await api(`/admin/tickets/${active.id}/status`, { body: { status: s, priority } })); toast(`Ticket ${s}`); loadList(); } catch (e: any) { toast(e.message, true); }
  };

  return (
    <>
      <PageHead title="Support" sub="Chat with customers and partners. Resolve tickets right here.">
        <Tabs id="who" value={who} onChange={setWho} options={[{ value: '', label: 'Everyone' }, { value: 'user', label: 'Customers' }, { value: 'partner', label: 'Partners' }]} />
        <Tabs id="tstatus" value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open' }, { value: 'pending', label: 'Waiting' }, { value: 'resolved', label: 'Resolved' }, { value: '', label: 'All' }]} />
      </PageHead>
      <div className="inbox">
        <div className="card inbox-list">
          {!list.length && <div className="empty">Inbox zero ✨</div>}
          <AnimatePresence initial={false}>
            {list.map((t) => (
              <motion.div layout key={t.id} className={`ticket-item ${active?.id === t.id ? 'active' : ''}`} onClick={() => openTicket(t.id)} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <b className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.subject}</b>
                  {t.last_sender !== 'admin' && t.status === 'open' && <span className="nav-badge">new</span>}
                </div>
                <div className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.last_message}</div>
                <div className="row small"><span className="badge">{t.opener_type === 'user' ? '👤' : '🏪'} {t.opener_name}</span><Badge v={t.status} />{t.priority === 'high' && <Badge v="high">urgent</Badge>}<span className="grow" /><span className="muted">{fmtDate(t.updated_at)}</span></div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
        <div className="card chat">
          {!active ? <div className="empty" style={{ margin: 'auto' }}>Select a conversation</div> : <>
            <div className="chat-head">
              <div className="grow"><b>{active.subject}</b><div className="muted small">{active.opener_type === 'user' ? 'Customer' : 'Partner'} · {active.opener?.name || '—'} · +91 {active.opener?.phone}{active.order_id ? ` · Order #${active.order_id}` : ''}</div></div>
              <Badge v={active.status} />
              <select className="input" style={{ width: 'auto' }} value={active.priority} onChange={(e) => setTicketStatus(active.status, e.target.value)}>{['low', 'normal', 'high'].map((p) => <option key={p}>{p}</option>)}</select>
              {active.status !== 'resolved' ? <button className="btn sm good" onClick={() => setTicketStatus('resolved')}><CheckCircle2 size={14} /> Resolve</button> : <button className="btn sm" onClick={() => setTicketStatus('open')}>Re-open</button>}
              {active.status !== 'closed' && <button className="btn sm" onClick={() => setTicketStatus('closed')}>Close</button>}
            </div>
            <div className="chat-body" ref={bodyRef}>
              <AnimatePresence initial={false}>
                {active.messages.map((m: any) => (
                  <motion.div key={m.id} className={`msg ${m.sender_type === 'admin' ? 'me' : 'them'}`}>
                    {m.body}<time>{m.sender_type === 'admin' ? (m.sender_id === me.id ? 'You' : 'Team') : active.opener?.name || m.sender_type} · {fmtDate(m.created_at)}</time>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            <div className="row" style={{ padding: '8px 14px 0', gap: 6 }}>{QUICK.map((q) => <button key={q} className="btn sm" style={{ fontWeight: 500 }} onClick={() => setText(q)}>{q.slice(0, 28)}…</button>)}</div>
            <div className="chat-input">
              <textarea className="input" style={{ minHeight: 44, height: 44 }} placeholder="Type a reply… (Enter to send, Shift+Enter for new line)" value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
              <button className="btn primary" onClick={send}><Send size={16} /></button>
            </div>
          </>}
        </div>
      </div>
    </>
  );
}
