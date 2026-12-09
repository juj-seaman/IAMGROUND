import { v } from '@gencow/core';
import { and, arrayContains, asc, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { normalizeQuestion } from './faqFields';
import { contacts, faqs } from './schema';
import { procedure } from './runtime';

const departments = {
  IT: { name: '정보화 지원팀', route: '시연용 지원 포털 → VDI 지원' },
  IAM: { name: '계정 관리팀', route: '시연용 지원 포털 → 계정 문의' },
  GROUP: { name: '업무시스템 운영팀', route: '시연용 지원 포털 → 전자결재 문의' },
  TRIAGE: { name: '지능정보화팀', route: '공식 접수 채널 확인 대기' },
} as const;

const publicInfo = [
  { id: 'WEB-01', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '연수원은 어떤 일을 하나요?', variants: ['한국해양수산연수원은 어떤 기관인가요?', '연수원 주요 업무가 궁금해요'], answer: '해양수산 분야 종사자를 위한 교육·훈련과 국가자격시험 등을 운영합니다.', source: '연수원 홈페이지 · 사업소개', url: 'https://www.seaman.or.kr/main.do' },
  { id: 'WEB-02', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '부산본원 주소가 어디인가요?', variants: ['연수원 본원 위치', '부산본원 찾아가는 길'], answer: '부산본원은 부산광역시 영도구 해양로 367(동삼동)에 있습니다.', source: '연수원 홈페이지 · 오시는 길', url: 'https://www.seaman.or.kr/portal/contents.do?mId=0401010000' },
  { id: 'WEB-03', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '용당캠퍼스 주소가 어디인가요?', variants: ['용당캠퍼스 위치', '용당캠퍼스 찾아가는 길'], answer: '용당캠퍼스는 부산광역시 남구 신선로 356번길 93에 있습니다.', source: '연수원 홈페이지 · 오시는 길', url: 'https://www.seaman.or.kr/portal/contents.do?mId=0401010000' },
  { id: 'WEB-04', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '연수원 대표 문의 전화번호가 무엇인가요?', variants: ['연수원 콜센터 전화', '대표번호 알려주세요'], answer: '대표 콜센터는 1899-3600입니다.', source: '연수원 홈페이지 · 대표 안내', url: 'https://www.seaman.or.kr/main.do' },
  { id: 'WEB-05', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '교육 신청은 어디서 하나요?', variants: ['교육 예약 방법', '교육과정 신청 방법'], answer: '교육별 신청 방법과 일정은 교육예약시스템에서 확인해 주세요. 과정에 따라 신청 조건과 접수 방법이 다를 수 있습니다.', source: '교육예약시스템', url: 'https://edu.seaman.or.kr/' },
  { id: 'WEB-06', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '국가자격시험 정보는 어디서 확인하나요?', variants: ['해기사 시험 일정 확인', '자격시험 접수 방법'], answer: '시험 일정과 원서 접수 안내는 국가자격시험 홈페이지에서 확인해 주세요.', source: '국가자격시험 홈페이지', url: 'https://lems.seaman.or.kr/main.do' },
  { id: 'WEB-07', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '교육 수료 이력이나 증명서는 어디서 확인하나요?', variants: ['교육이수증 발급', '수료증 재발급'], answer: '교육이수 현황 조회와 증명서 신청은 교육예약시스템에서 확인해 주세요. 로그인이나 과정별 조건이 있을 수 있습니다.', source: '교육예약시스템 회원 서비스 안내', url: 'https://edu.seaman.or.kr/eduRsv/guide/selectMemberSignUp.do' },
  { id: 'WEB-08', tagCode: 'ORG', tagLabel: '연수원 기본 안내 · 제안', question: '선원 교육 정보와 예약은 어디서 보나요?', variants: ['선원포털 교육 예약', '선원 교육 일정 확인'], answer: '선원포털에서 연간 교육·시험 일정과 교육 예약 정보를 확인하실 수 있습니다.', source: '한국해양수산연수원 선원포털', url: 'https://www.alime.or.kr/' },
] as const;

const routingOnly = [
  { code: 'ACC-05', phrases: ['외부망 VDI 비밀번호 초기화', '외부망 VDI 비밀번호를 잊었어요. 어디에 문의하나요?'], name: '전산실', route: '051-620-5765', answer: '외부망 VDI 비밀번호 초기화는 전산실로 문의해 주세요. 초기화 절차는 담당자에게 확인해 주세요.' },
  { code: 'ACC-06', phrases: ['K-Ocean portal 비밀번호 초기화', '업무포털 비밀번호 초기화', 'K-Ocean portal 비밀번호를 잊었어요', '업무포털 비밀번호를 잊었어요'], name: '지능정보화팀', route: '051-620-5762', answer: '비밀번호 초기화는 계정 본인이 지능정보화팀에 전화해 요청해 주세요.' },
  { code: 'ACC-07', phrases: ['경영관리 ERP 비밀번호 초기화', 'ERP 비밀번호 초기화', '경영관리 ERP 비밀번호를 잊었어요', 'ERP 비밀번호를 잊었어요'], name: '지능정보화팀', route: '051-620-5762', answer: '비밀번호 초기화는 계정 본인이 지능정보화팀에 전화해 요청해 주세요.' },
] as const;

const tagLabels = {
  NET: '접속 환경',
  ACC: '계정·인증',
  SYS: '업무시스템',
  ORG: '연수원 기본 안내 · 제안',
  ETC: '기타·미확인',
} as const;

const exampleItems = [
  ...publicInfo.map((item) => ({ ...item, tagLabel: tagLabels[item.tagCode], kind: 'answer' })),
  ...routingOnly.map((item) => ({ id: item.code, tagCode: 'ACC', tagLabel: tagLabels.ACC, question: item.phrases[0], answer: `${item.answer} 담당: ${item.name} ${item.route}`, kind: 'route' })),
  { id: 'ETC-01', tagCode: 'ETC', tagLabel: tagLabels.ETC, question: '등록 FAQ에 없는 질문을 하면 어떻게 되나요?', answer: '등록된 근거에서 답을 확인할 수 없으면 답변을 보류하고 지능정보화팀의 사람 검토로 이관합니다. 실제 접수·전송은 아직 연결되지 않았습니다.', kind: 'hold' },
] as const;

function categoryCode(category: string) {
  const known = Object.entries(tagLabels).find(([, label]) => label === category);
  return known?.[0] ?? `faq:${category}`;
}

export const catalog = procedure.query
  .name('inquiries.catalog')
  .allowAnonymous()
  .output(v.object({
    items: v.array(v.object({ id: v.string(), tagCode: v.string(), tagLabel: v.string(), question: v.string(), answer: v.string(), kind: v.string() })),
  }))
  .handler(async ({ context }) => {
    const rows = await context.db.select({
      id: faqs.id, category: faqs.category, question: faqs.question, answer: faqs.answer,
    }).from(faqs).where(eq(faqs.status, 'published')).orderBy(asc(faqs.createdAt), asc(faqs.id)).limit(1000);
    const managed = rows.map(row => ({
      id: row.id, tagCode: categoryCode(row.category), tagLabel: row.category,
      question: row.question, answer: row.answer, kind: 'answer',
    }));
    return { items: [...managed, ...exampleItems] };
  });

export const answerInquiry = procedure.query
  .name('inquiries.answer')
  .allowAnonymous()
  .input(v.object({ question: v.string() }))
  .output(v.object({
    kind: v.string(),
    id: v.optional(v.string()),
    answer: v.string(),
    source: v.optional(v.string()),
    url: v.optional(v.string()),
    public: v.optional(v.boolean()),
    department: v.optional(v.string()),
    route: v.optional(v.string()),
    assignee: v.optional(v.string()),
    handoffConnected: v.optional(v.boolean()),
  }))
  .handler(async ({ context, input }) => {
    const question = normalizeQuestion(input.question.slice(0, 301));
    if (question && input.question.length <= 300) {
      const [entry] = await context.db.select({
        id: faqs.id, answer: faqs.answer, source: faqs.reference,
        department: faqs.department, route: faqs.phone, contactId: faqs.contactId,
        contactDepartment: contacts.department, contactPhone: contacts.phone,
        contactAssignee: contacts.assignee, showAssignee: contacts.showAssignee,
      }).from(faqs).leftJoin(contacts, and(eq(faqs.contactId, contacts.id), isNull(contacts.archivedAt),
        eq(contacts.state, '사용'), eq(contacts.visibility, '공개'))).where(and(eq(faqs.status, 'published'),
        or(eq(faqs.questionKey, question), arrayContains(faqs.aliases, [question]))))
        .orderBy(desc(sql`(${eq(faqs.questionKey, question)})`), asc(faqs.id)).limit(1);
      if (entry) {
        return {
          kind: 'answer', id: entry.id, answer: entry.answer,
          source: entry.source || undefined, url: undefined, public: false,
          department: entry.contactDepartment || entry.department || undefined,
          route: (entry.contactId ? entry.contactPhone : entry.route) || undefined,
          assignee: entry.showAssignee === '예' ? entry.contactAssignee || undefined : undefined,
          handoffConnected: undefined,
        };
      }
    }
    const publicEntry = publicInfo.find((item) => [item.question, ...item.variants].some((phrase) => normalizeQuestion(phrase) === question));
    if (publicEntry) {
      return { kind: 'answer' as const, id: publicEntry.id, answer: publicEntry.answer, source: publicEntry.source, url: publicEntry.url, public: true, department: undefined, route: undefined, assignee: undefined, handoffConnected: undefined };
    }

    const directRoute = routingOnly.find((item) => item.phrases.some((phrase) => normalizeQuestion(phrase) === question));
    if (directRoute) {
      return { kind: 'route' as const, id: directRoute.code, answer: directRoute.answer, source: undefined, url: undefined, public: undefined, department: directRoute.name, route: directRoute.route, assignee: undefined, handoffConnected: undefined };
    }

    return { kind: 'hold' as const, id: undefined, answer: '등록된 근거에서 답을 확인하지 못했습니다. 정확한 확인을 위해 담당 부서의 사람 검토가 필요합니다.', source: undefined, url: undefined, public: undefined, department: departments.TRIAGE.name, route: departments.TRIAGE.route, assignee: undefined, handoffConnected: false };
  });
