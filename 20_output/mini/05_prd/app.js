const { entries, publicInfo, departments, routingOnly } = window.faqData;
const trigger = document.querySelector('.hero-cta');
const panel = document.querySelector('#u215-panel');
const overlay = panel.parentElement;
const page = document.querySelectorAll('.site-header, main, .site-footer');
const messages = panel.querySelector('.u215-ms');
const tabs = panel.querySelector('.u215-quick-tabs');
const quickList = panel.querySelector('.u215-quick-list');
const form = panel.querySelector('form');
const input = form.querySelector('input');
const send = form.querySelector('button');
const [vdi, account, approval] = entries;
const groups = [
  ['접속·계정', [vdi.question, account.question, ...routingOnly.map(item => item.phrases[0])]],
  ['업무시스템', [approval.question]],
  ['연수원 안내', publicInfo.map(item => item.question)],
  ['기타·이관', ['등록 FAQ에 없는 질문을 하면 어떻게 되나요?']]
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function setChatOpen(open) {
  if (!open) page.forEach(node => { node.inert = false; });
  overlay.classList.toggle('is-open', open);
  panel.inert = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (open) {
    page.forEach(node => { node.inert = true; });
    input.focus({ preventScroll: true });
  } else {
    trigger.focus({ preventScroll: true });
  }
}

function normalize(value) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '').trim();
}

function addReply(text, label, title, source, url) {
  const reply = element('div', 'u215-message u215-message-bot');
  const reference = element('aside', 'u215-reference');
  const heading = element('strong', '', title);
  const description = element('small', '', source);
  heading.title = title;
  description.title = source;
  reference.setAttribute('aria-label', label);
  reference.append(element('span', 'u215-reference-label', label), heading, description);
  if (url) {
    const link = element('a', 'u215-link', '원문 ↗');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    reference.append(link);
  }
  reply.append(element('div', 'u215-b bt', text), reference);
  messages.append(reply);
}

function ask(value) {
  const question = value.trim();
  if (!question) return;

  input.value = '';
  send.disabled = true;
  messages.querySelector('.u215-handoff')?.remove();
  const message = element('div', 'u215-message u215-message-me');
  message.append(element('div', 'u215-b me', question));
  messages.append(message);

  const key = normalize(question);
  const match = item => [item.question, ...item.variants].some(phrase => normalize(phrase) === key);
  const publicEntry = publicInfo.find(match);
  const entry = entries.find(match);
  const directRoute = routingOnly.find(item => item.phrases.some(phrase => normalize(phrase) === key));

  if (publicEntry) {
    addReply(publicEntry.answer, '근거 자료', publicEntry.id, publicEntry.source, publicEntry.url);
  } else if (entry) {
    const department = departments[entry.department];
    addReply(`${entry.excerpt}\n담당: ${department.name} · ${department.route} (합성 예시)`,
      '근거 자료', entry.id, `${entry.source} (합성 자료)`);
  } else if (directRoute) {
    addReply(`${directRoute.guidance}\n담당: ${directRoute.name} · ${directRoute.route}`,
      '담당 안내', directRoute.code, '등록된 문의별 담당 부서 안내입니다.');
  } else {
    const department = departments.TRIAGE;
    addReply(`답변을 보류합니다. 등록된 근거에서 답을 확인하지 못했습니다. 정확한 확인을 위해 담당 부서의 사람 검토가 필요합니다.\n사람 검토·이관: ${department.name} · ${department.route}`,
      '확인 결과', '등록된 자료에서 근거를 찾지 못했습니다', '담당자의 확인이 필요합니다. 실제 문의 접수·전송은 연결되지 않았습니다.');
    const handoff = element('div', 'u215-handoff');
    const button = element('button', '', '이관 요청 만들기');
    button.type = 'button';
    button.addEventListener('click', () => {
      button.disabled = true;
      handoff.append(element('small', '', '시연용 이관 요청을 화면에 만들었습니다. 실제 전송·저장은 연결되지 않았습니다.'));
      messages.scrollTop = messages.scrollHeight;
    });
    handoff.append(button);
    messages.append(handoff);
  }
  messages.scrollTop = messages.scrollHeight;
}

function selectGroup(index) {
  const [label, questions] = groups[index];
  for (const [position, tab] of Array.from(tabs.children).entries()) {
    const selected = position === index;
    tab.classList.toggle('is-selected', selected);
    tab.setAttribute('aria-pressed', String(selected));
  }
  quickList.setAttribute('aria-label', `${label} 빠른 문의`);
  quickList.replaceChildren(...questions.map(question => {
    const button = element('button', 'u215-qk', question);
    button.type = 'button';
    button.addEventListener('click', () => ask(question));
    return button;
  }));
}

for (const [index, [label]] of groups.entries()) {
  const tab = element('button', 'u215-quick-tab', label);
  tab.type = 'button';
  tab.addEventListener('click', () => selectGroup(index));
  tabs.append(tab);
}
selectGroup(0);

trigger.setAttribute('aria-expanded', 'false');
trigger.addEventListener('click', () => setChatOpen(true));
panel.querySelector('.u215-close').addEventListener('click', () => setChatOpen(false));
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') setChatOpen(false);
  if (event.key !== 'Tab') return;
  const controls = panel.querySelectorAll('button:not(:disabled), input, a[href]');
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
input.addEventListener('input', () => { send.disabled = !input.value.trim(); });
form.addEventListener('submit', event => {
  event.preventDefault();
  ask(input.value);
});
