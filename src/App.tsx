import InquiryChat from './InquiryChat';
import AdminFileCabinet from './AdminFileCabinet';

const helpTopics = [
  { number: '01', title: '접속·로그인', detail: '내부망·외부망 접속, VDI 로그인과 업무 계정 잠금 문의' },
  { number: '02', title: '비밀번호 초기화', detail: 'K-Ocean portal·경영관리 ERP는 계정 본인이 지능정보화팀에 요청해 주세요. 외부망 VDI는 전산실로 안내합니다.' },
  { number: '03', title: '업무 시스템', detail: '업무포털과 업무 시스템 사용 방법, 등록된 FAQ 안내' },
];

const steps = [
  { number: '1', title: '질문을 입력합니다', detail: '빠른 질문을 고르거나 궁금한 내용을 직접 작성하세요.' },
  { number: '2', title: '근거와 담당을 확인합니다', detail: '등록된 FAQ에 답이 있으면 근거와 담당 부서를 함께 안내합니다.' },
  { number: '3', title: '확인할 수 없으면 이관합니다', detail: '자료에 없는 질문은 답변을 보류하고 담당자의 검토가 필요하다고 알려드립니다.' },
];

export default function App() {
  if (window.location.pathname === '/admin') return <AdminFileCabinet />;

  return (
    <div className="landing-page">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#top" aria-label="아이엠그라운드 정보화 문의 홈">
            <span className="brand-mark" aria-hidden="true">K</span>
            <span><strong>아이엠그라운드</strong><small>정보화 문의</small></span>
          </a>
          <nav aria-label="페이지 메뉴">
            <a href="#service">서비스 안내</a>
            <a href="#topics">문의 분야</a>
          </nav>
          <a className="header-cta" href="/admin">관리자 로그인</a>
        </div>
      </header>

      <main id="top">
        <div className="home-chat">
          <InquiryChat />
        </div>

        <section id="service" className="service-section" aria-labelledby="service-title">
          <div className="section-heading">
            <p className="eyebrow">HOW IT WORKS</p>
            <h2 id="service-title">질문부터 담당 안내까지<br />간단하게 확인하세요.</h2>
          </div>
          <div className="steps-grid">
            {steps.map((step) => <article className="step-card" key={step.number}>
              <span className="step-number">{step.number}</span>
              <h3>{step.title}</h3>
              <p>{step.detail}</p>
            </article>)}
          </div>
        </section>

        <section id="topics" className="topics-section" aria-labelledby="topics-title">
          <div className="section-heading section-heading-row">
            <div><p className="eyebrow">SUPPORTED TOPICS</p><h2 id="topics-title">이런 문의를 도와드립니다.</h2></div>
          </div>
          <div className="topics-grid">
            {helpTopics.map((topic) => <article className="topic-card" key={topic.number}>
              <span>{topic.number}</span><h3>{topic.title}</h3><p>{topic.detail}</p>
            </article>)}
          </div>
          <div className="handoff-banner">
            <span className="handoff-icon" aria-hidden="true">i</span>
            <p><strong>등록 자료에서 답을 찾지 못하면 추측하지 않습니다.</strong><br />답변을 보류하고 지능정보화팀 검토가 필요하다고 안내합니다. 실제 문의 접수·전송은 아직 연결되어 있지 않습니다.</p>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div><strong>아이엠그라운드 정보화 문의</strong><span>한국해양수산연수원 임직원 안내 서비스</span></div>
        <div className="footer-links"><a href="/docs/PRD.md#change-history">서비스 변경 이력 · 관리자 파일함</a><a href="/docs/FAQ.md">FAQ 및 담당 부서 표</a><a href="/admin">관리자 파일함</a></div>
      </footer>
    </div>
  );
}
