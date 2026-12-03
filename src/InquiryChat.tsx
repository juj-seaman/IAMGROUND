// Lucian UX/UI Prompt #215 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#215
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useQuery } from '@gencow/react';
import { api } from './gencow/api';
import './inquiry-chat.css';

type InquiryChatProps = { open: boolean; onOpenChange: (value: boolean) => void; onCloseFocus: () => void };
type ChatEvidence = { label: string; title: string; source: string; url?: string };
type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; evidence?: ChatEvidence };

export default function InquiryChat({ open, onOpenChange, onCloseFocus }: InquiryChatProps) {
  const [question, setQuestion] = useState('');
  const [submitted, setSubmitted] = useState<string>();
  const [handoffCreated, setHandoffCreated] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [requestId, setRequestId] = useState(0);
  const [selectedQuickGroup, setSelectedQuickGroup] = useState('ACCESS');
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { data: catalog } = useQuery(api.inquiries.catalog);
  const { data: result, isLoading } = useQuery(api.inquiries.answer, submitted ? { question: submitted } : 'skip');

  function closeChat() {
    onOpenChange(false);
    window.setTimeout(onCloseFocus, 0);
  }

  useEffect(() => {
    if (!open) return;
    const target = reducedMotion ? 0 : 350;
    const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), target);
    return () => window.clearTimeout(timer);
  }, [open, reducedMotion]);

  useEffect(() => {
    if (!open || !messagesRef.current) return;
    messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [open, messages, isLoading]);

  useEffect(() => {
    if (!submitted || isLoading) return;
    if (!result) {
      setMessages((current) => [...current.filter((message) => message.id !== `answer:${requestId}`), { id: `answer:${requestId}`, role: 'assistant', text: '문의 결과를 불러오지 못했습니다. 잠시 후 다시 문의해 주세요.' }]);
      return;
    }
    let text: string;
    let evidence: ChatEvidence;
    if (result.kind === 'answer') {
      text = `${result.answer}${result.department ? `\n담당: ${result.department}${result.route ? ` · ${result.route}` : ''}` : ''}`;
      evidence = { label: '근거 자료', title: result.id ?? '등록 자료', source: result.source ?? '출처 설명이 등록되지 않았습니다.', url: result.url };
    } else if (result.kind === 'route') {
      text = `${result.answer}\n담당: ${result.department}${result.route ? ` · ${result.route}` : ''}`;
      evidence = { label: '담당 안내', title: result.id ?? '문의 경로', source: '등록된 문의별 담당 부서 안내입니다.' };
    } else {
      text = `답변을 보류합니다. ${result.answer}\n사람 검토·이관: ${result.department}${result.route ? ` · ${result.route}` : ''}`;
      evidence = { label: '확인 결과', title: '등록된 자료에서 근거를 찾지 못했습니다', source: '담당자의 확인이 필요합니다. 실제 문의 접수·전송은 연결되지 않았습니다.' };
    }
    setMessages((current) => [...current.filter((message) => message.id !== `answer:${requestId}`), { id: `answer:${requestId}`, role: 'assistant', text, evidence }]);
  }, [submitted, requestId, result, isLoading]);

  function ask(value: string) {
    const trimmed = value.trim();
    if (!trimmed || isLoading) return;
    setQuestion('');
    setHandoffCreated(false);
    setMessages((current) => [...current, { id: `user:${Date.now()}`, role: 'user', text: trimmed }]);
    setRequestId((current) => current + 1);
    setSubmitted(trimmed);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      closeChat();
      return;
    }
    if (event.key === 'Tab' && open) {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.u215-wg button:not(:disabled),.u215-wg input:not(:disabled),.u215-wg a[href]')).filter((node) => node.tabIndex >= 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  const fallbackQuestions = [
    { id: 'FAQ-01', tagCode: 'NET', question: 'VDI에 어떻게 접속하나요?' },
    { id: 'FAQ-02', tagCode: 'ACC', question: '업무 계정이 잠겼어요.' },
    { id: 'ACC-05', tagCode: 'ACC', question: '외부망 VDI 비밀번호 초기화' },
    { id: 'ACC-06', tagCode: 'ACC', question: 'K-Ocean portal 비밀번호 초기화' },
    { id: 'ACC-07', tagCode: 'ACC', question: '경영관리 ERP 비밀번호 초기화' },
    { id: 'FAQ-03', tagCode: 'SYS', question: '완료된 전자결재 문서는 어디서 보나요?' },
    { id: 'WEB-01', tagCode: 'ORG', question: '연수원은 어떤 일을 하나요?' },
    { id: 'WEB-02', tagCode: 'ORG', question: '부산본원 주소가 어디인가요?' },
    { id: 'WEB-03', tagCode: 'ORG', question: '용당캠퍼스 주소가 어디인가요?' },
    { id: 'WEB-04', tagCode: 'ORG', question: '연수원 대표 문의 전화번호가 무엇인가요?' },
    { id: 'WEB-05', tagCode: 'ORG', question: '교육 신청은 어디서 하나요?' },
    { id: 'WEB-06', tagCode: 'ORG', question: '국가자격시험 정보는 어디서 확인하나요?' },
    { id: 'WEB-07', tagCode: 'ORG', question: '교육 수료 이력이나 증명서는 어디서 확인하나요?' },
    { id: 'WEB-08', tagCode: 'ORG', question: '선원 교육 정보와 예약은 어디서 보나요?' },
    { id: 'ETC-01', tagCode: 'ETC', question: '등록 FAQ에 없는 질문을 하면 어떻게 되나요?' },
  ];
  const quickGroups = [
    { id: 'ACCESS', label: '접속·계정', tagCodes: ['NET', 'ACC'] },
    { id: 'SYS', label: '업무시스템', tagCodes: ['SYS'] },
    { id: 'ORG', label: '연수원 안내', tagCodes: ['ORG'] },
    { id: 'ETC', label: '기타·이관', tagCodes: ['ETC'] },
  ];
  const activeQuickGroup = quickGroups.find((group) => group.id === selectedQuickGroup) ?? quickGroups[0];
  const quickQuestions = (catalog?.items ?? fallbackQuestions).filter((item) => activeQuickGroup.tagCodes.includes(item.tagCode));
  const hasHold = result?.kind === 'hold' && submitted && !isLoading;

  return (
    <div className={`ux u215${open ? ' is-open' : ''}`} onKeyDown={handleKeyDown}>
      <section id="u215-panel" className="u215-wg" role="dialog" aria-modal={open} aria-label="아이엠그라운드 정보화 상담" aria-hidden={!open}>
        <header className="u215-wh">
          <div className="u215-brand" aria-hidden="true">K</div>
          <div className="u215-heading"><b>정보화 문의 상담</b><small>등록된 자료를 확인해 안내해요</small></div>
          <button className="u215-close" type="button" tabIndex={open ? 0 : -1} onClick={closeChat} aria-label="상담 닫기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
        </header>
        <div ref={messagesRef} className="u215-ms" aria-live="polite" aria-relevant="additions text">
          <div className="u215-b bt">안녕하세요. 정보화 문의를 도와드릴게요. 빠른 질문을 선택하거나 문의를 입력해 주세요.</div>
          {messages.map((message) => <div className={`u215-message ${message.role === 'user' ? 'u215-message-me' : 'u215-message-bot'}`} key={message.id}>
            <div className={`u215-b ${message.role === 'user' ? 'me' : 'bt'}`}>{message.text}</div>
            {message.evidence && <aside className="u215-reference" aria-label={message.evidence.label}>
              <span className="u215-reference-label">{message.evidence.label}</span>
              <strong title={message.evidence.title}>{message.evidence.title}</strong>
              <small title={message.evidence.source}>{message.evidence.source}</small>
              {message.evidence.url && <a className="u215-link" href={message.evidence.url} target="_blank" rel="noreferrer" tabIndex={open ? 0 : -1} aria-label="근거 원문을 새 창에서 확인">원문 <span aria-hidden="true">↗</span></a>}
            </aside>}
          </div>)}
          {isLoading && <div className="u215-ty" role="status" aria-label="답변을 확인하고 있습니다"><i /><i /><i /></div>}
          {hasHold && <div className="u215-handoff">
            <button type="button" tabIndex={open ? 0 : -1} disabled={handoffCreated} onClick={() => setHandoffCreated(true)}>이관 요청 만들기</button>
            {handoffCreated && <small>시연용 이관 요청을 화면에 만들었습니다. 실제 전송·저장은 연결되지 않았습니다.</small>}
          </div>}
        </div>
        <div className="u215-qs">
          <div className="u215-quick-tabs" role="group" aria-label="빠른 문의 주제">
            {quickGroups.map((group) => <button className={`u215-quick-tab${group.id === activeQuickGroup.id ? ' is-selected' : ''}`} type="button" key={group.id} tabIndex={open ? 0 : -1} aria-pressed={group.id === activeQuickGroup.id} onClick={() => setSelectedQuickGroup(group.id)}>{group.label}</button>)}
          </div>
          <div className="u215-quick-list" role="group" aria-label={`${activeQuickGroup.label} 빠른 문의`}>
            {quickQuestions.map((item) => <button className="u215-qk" type="button" key={item.id} tabIndex={open ? 0 : -1} disabled={isLoading} onClick={() => ask(item.question)}>{item.question}</button>)}
            {quickQuestions.length === 0 && <span className="u215-quick-empty">등록된 빠른 문의가 없습니다.</span>}
          </div>
        </div>
        <form className="u215-ip" onSubmit={(event) => { event.preventDefault(); ask(question); }}>
          <input ref={inputRef} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="문의 내용을 입력하세요" aria-label="문의 내용" maxLength={300} tabIndex={open ? 0 : -1} />
          <button type="submit" disabled={!question.trim() || isLoading} aria-label="문의 보내기" tabIndex={open ? 0 : -1}>전송</button>
        </form>
      </section>
    </div>
  );
}
