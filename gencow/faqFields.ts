export const faqFields = [
  { key: 'category', label: '문의 유형', max: 80, required: true },
  { key: 'question', label: '질문', max: 300, required: true },
  { key: 'answer', label: '답변', max: 5000, required: true },
  { key: 'department', label: '처리 부서', max: 200, required: false },
  { key: 'reference', label: '참고문서', max: 1000, required: false },
  { key: 'phone', label: '업무용 전화회선', max: 200, required: false },
  { key: 'remarks', label: '비고', max: 2000, required: false },
] as const;

export type FaqValues = Record<(typeof faqFields)[number]['key'], string>;

export function normalizeQuestion(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '').trim();
}

export function validateFaq(values: FaqValues) {
  return faqFields.flatMap(({ key, label, max, required }) => {
    const value = values[key].trim();
    if (required && (!value || (key === 'question' && !normalizeQuestion(value)))) return [`${label}을 입력해 주세요.`];
    if (value.length > max || value.includes('\0')) return [`${label}은 유효한 ${max}자 이내의 텍스트여야 합니다.`];
    return [];
  });
}
