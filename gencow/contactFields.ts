export const contactFields = [
  { key: 'department', label: '담당 부서', max: 200, required: true },
  { key: 'task', label: '담당 업무', max: 300, required: true },
  { key: 'category', label: '업무 분류', max: 80 },
  { key: 'assignee', label: '업무 담당자', max: 100 },
  { key: 'phone', label: '업무용 전화회선', max: 80 },
  { key: 'system', label: '관련 시스템', max: 150 },
  { key: 'visibility', label: '공개 범위', max: 10, options: ['내부', '공개'] },
  { key: 'showAssignee', label: '담당자 공개', max: 10, options: ['아니요', '예'] },
  { key: 'state', label: '유효 상태', max: 10, options: ['사용', '미사용'] },
  { key: 'remarks', label: '비고', max: 2000 },
] as const;

export type ContactValues = Record<(typeof contactFields)[number]['key'], string>;
export const emptyContact: ContactValues = {
  department: '', task: '', category: '', assignee: '', phone: '', system: '', remarks: '',
  visibility: '내부', showAssignee: '아니요', state: '사용',
};

export function contactKey(values: ContactValues) {
  return JSON.stringify([values.department, values.task].map(value =>
    value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')));
}

export function validateContact(values: ContactValues) {
  return contactFields.flatMap(field => {
    const value = values[field.key].trim();
    if ('required' in field && !value) return [`${field.label} 항목을 입력해 주세요.`];
    if ('options' in field && !(field.options as readonly string[]).includes(value)) return [`${field.label} 값을 확인해 주세요.`];
    if (value.length > field.max || value.includes('\0')) return [`${field.label}은 ${field.max}자 이내여야 합니다.`];
    if (field.key === 'phone' && value && (!/^[0-9+() .,-]+$/.test(value) || !/\d{3}/.test(value.replace(/\D/g, '')))) {
      return ['업무용 전화회선은 전화번호 형식으로 입력해 주세요.'];
    }
    return [];
  });
}
