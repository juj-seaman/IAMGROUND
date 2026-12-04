window.faqData = {
  version: 'SYN-01',
  departments: {
    IT: { name: '정보화 지원팀', route: '시연용 지원 포털 → VDI 지원' },
    IAM: { name: '계정 관리팀', route: '시연용 지원 포털 → 계정 문의' },
    GROUP: { name: '업무시스템 운영팀', route: '시연용 지원 포털 → 전자결재 문의' },
    TRIAGE: { name: '지능정보화팀', route: '공식 접수 채널 확인 대기' }
  },
  routingOnly: [
    {
      code: 'ACC-05',
      phrases: ['외부망 VDI 비밀번호 초기화', '외부망 VDI 비밀번호를 잊었어요. 어디에 문의하나요?'],
      name: '전산실',
      route: '051-620-5765',
      guidance: '초기화 방법은 확인이 필요합니다. 아래 담당 부서에 문의해 주세요.'
    },
    {
      code: 'ACC-06',
      phrases: ['K-Ocean portal 비밀번호 초기화', '업무포털 비밀번호 초기화', 'K-Ocean portal 비밀번호를 잊었어요', '업무포털 비밀번호를 잊었어요'],
      name: '지능정보화팀',
      route: '051-620-5762',
      guidance: '비밀번호 초기화는 계정 본인이 지능정보화팀에 전화해 요청해 주세요.'
    },
    {
      code: 'ACC-07',
      phrases: ['경영관리 ERP 비밀번호 초기화', 'ERP 비밀번호 초기화', '경영관리 ERP 비밀번호를 잊었어요', 'ERP 비밀번호를 잊었어요'],
      name: '지능정보화팀',
      route: '051-620-5762',
      guidance: '비밀번호 초기화는 계정 본인이 지능정보화팀에 전화해 요청해 주세요.'
    }
  ],
  publicInfo: [
    { id: 'WEB-01', question: '연수원은 어떤 일을 하나요?', variants: ['한국해양수산연수원은 어떤 기관인가요?', '연수원 주요 업무가 궁금해요'], answer: '해양수산 분야 종사자를 위한 교육·훈련과 국가자격시험 등을 운영합니다.', source: '연수원 홈페이지 · KIMFT 사업소개', url: 'https://www.seaman.or.kr/main.do' },
    { id: 'WEB-02', question: '부산본원 주소가 어디인가요?', variants: ['연수원 본원 위치', '부산본원 찾아가는 길'], answer: '부산본원은 부산광역시 영도구 해양로 367(동삼동)에 있습니다.', source: '연수원 홈페이지 · 오시는 길', url: 'https://www.seaman.or.kr/portal/contents.do?mId=0401010000' },
    { id: 'WEB-03', question: '용당캠퍼스 주소가 어디인가요?', variants: ['용당캠퍼스 위치', '용당캠퍼스 찾아가는 길'], answer: '용당캠퍼스는 부산광역시 남구 신선로 356번길 93에 있습니다.', source: '연수원 홈페이지 · 오시는 길', url: 'https://www.seaman.or.kr/portal/contents.do?mId=0401010000' },
    { id: 'WEB-04', question: '연수원 대표 문의 전화번호가 무엇인가요?', variants: ['연수원 콜센터 전화', '대표번호 알려주세요'], answer: '대표 콜센터는 1899-3600입니다.', source: '연수원 홈페이지 · 대표 안내', url: 'https://www.seaman.or.kr/main.do' },
    { id: 'WEB-05', question: '교육 신청은 어디서 하나요?', variants: ['교육 예약 방법', '교육과정 신청 방법'], answer: '교육별 신청 방법과 일정은 교육예약시스템에서 확인해 주세요. 과정에 따라 신청 조건과 접수 방법이 다를 수 있습니다.', source: '교육예약시스템', url: 'https://edu.seaman.or.kr/' },
    { id: 'WEB-06', question: '국가자격시험 정보는 어디서 확인하나요?', variants: ['해기사 시험 일정 확인', '자격시험 접수 방법'], answer: '시험 일정과 원서 접수 안내는 국가자격시험 홈페이지에서 확인해 주세요.', source: '국가자격시험 홈페이지', url: 'https://lems.seaman.or.kr/main.do' },
    { id: 'WEB-07', question: '교육 수료 이력이나 증명서는 어디서 확인하나요?', variants: ['교육이수증 발급', '수료증 재발급'], answer: '교육이수 현황 조회와 증명서 신청은 교육예약시스템에서 확인해 주세요. 로그인이나 과정별 조건이 있을 수 있습니다.', source: '교육예약시스템 회원 서비스 안내', url: 'https://edu.seaman.or.kr/eduRsv/guide/selectMemberSignUp.do' },
    { id: 'WEB-08', question: '선원 교육 정보와 예약은 어디서 보나요?', variants: ['선원포털 교육 예약', '선원 교육 일정 확인'], answer: '선원포털에서 연간 교육·시험 일정과 교육 예약 정보를 확인하실 수 있습니다.', source: '한국해양수산연수원 선원포털', url: 'https://www.alime.or.kr/' }
  ],
  entries: [
    {
      id: 'FAQ-01',
      question: 'VDI에 어떻게 접속하나요?',
      variants: ['VDI 접속 방법', '가상 데스크톱 접속 방법'],
      department: 'IT',
      source: 'VDI 이용 안내 §1 접속',
      excerpt: '기관에서 승인한 VDI 접속 프로그램을 열고 업무 계정으로 로그인해 주세요.'
    },
    {
      id: 'FAQ-02',
      question: '업무 계정이 잠겼어요.',
      variants: ['계정 잠금 해제 방법', '계정이 잠겼어요'],
      department: 'IAM',
      source: '업무 계정 안내 §2 잠금',
      excerpt: '계정이 잠기면 계정 문의 메뉴에서 본인 확인과 잠금 해제를 요청해 주세요.'
    },
    {
      id: 'FAQ-03',
      question: '완료된 전자결재 문서는 어디서 보나요?',
      variants: ['전자결재 완료 문서 조회', '완료된 결재 문서 조회'],
      department: 'GROUP',
      source: '전자결재 안내 §3 문서 조회',
      excerpt: '전자결재의 완료 문서함에서 문서 제목이나 결재일로 검색해 주세요.'
    }
  ]
};




