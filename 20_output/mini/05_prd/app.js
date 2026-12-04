const { version, entries, publicInfo, departments, routingOnly } = window.faqData;
const form = document.querySelector('#question');
const query = document.querySelector('#query');
const status = document.querySelector('#status');
const answerDetails = document.querySelector('#answer-details');
const answer = document.querySelector('#answer');
const source = document.querySelector('#source');
const excerpt = document.querySelector('#excerpt');
const publicSource = document.querySelector('#public-source');
const publicSourceLink = document.querySelector('#public-source-link');
const routing = document.querySelector('#routing');
const route = document.querySelector('#route');
const handoff = document.querySelector('#handoff');
const handoffButton = document.querySelector('#handoff-button');
const handoffResult = document.querySelector('#handoff-result');
const examples = document.querySelector('#examples');
let pendingQuestion = '';

function normalize(value) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '').trim();
}

query.addEventListener('input', () => query.setCustomValidity(''));

form.addEventListener('submit', event => {
  event.preventDefault();
  const input = query.value.trim();
  if (!input) {
    query.setCustomValidity('문의 내용을 입력하세요.');
    query.reportValidity();
    return;
  }

  const publicEntry = publicInfo.find(item =>
    [item.question, ...item.variants].some(phrase => normalize(phrase) === normalize(input))
  );
  const entry = publicEntry ? null : entries.find(item =>
    [item.question, ...item.variants].some(phrase => normalize(phrase) === normalize(input))
  );
  const directRoute = !entry && !publicEntry && routingOnly.find(item =>
    item.phrases.some(phrase => normalize(phrase) === normalize(input))
  );

  answerDetails.hidden = !entry && !publicEntry;
  answer.textContent = entry?.excerpt ?? publicEntry?.answer ?? '';
  source.textContent = entry ? `${entry.id} · ${version} · ${entry.source} (합성 자료)` : publicEntry?.source ?? '';
  excerpt.textContent = entry?.excerpt ?? publicEntry?.answer ?? '';
  publicSource.hidden = !publicEntry;
  publicSourceLink.href = publicEntry?.url ?? '';

  routing.hidden = !entry && !directRoute;
  route.textContent = entry ? `${departments[entry.department].name} · ${departments[entry.department].route} (합성 예시)` : '';
  if (directRoute) route.textContent = `${directRoute.code} · ${directRoute.name} · ${directRoute.route}`;

  handoff.hidden = Boolean(entry || publicEntry || directRoute);
  handoffButton.disabled = false;
  handoffResult.hidden = true;
  handoffResult.textContent = '';
  pendingQuestion = entry || publicEntry || directRoute ? '' : input;

  status.textContent = publicEntry
    ? '연수원 공식 홈페이지에서 안내를 찾았습니다.'
    : entry
      ? '등록 FAQ에서 답변을 찾았습니다.'
      : directRoute
        ? directRoute.guidance
        : '등록된 안내에서 확인하기 어렵습니다. 이관이 필요하시면 아래 버튼을 눌러 주세요.';
});

handoffButton.addEventListener('click', () => {
  if (!pendingQuestion) return;
  handoffResult.textContent = `시연 요청 생성 · ${departments.TRIAGE.name} · 문의 내용 “${pendingQuestion}” · 전송 상태 미연결`;
  handoffResult.hidden = false;
  handoffButton.disabled = true;
});

for (const entry of [...entries, ...publicInfo]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = entry.question;
  button.addEventListener('click', () => {
    query.value = entry.question;
    query.setCustomValidity('');
    form.requestSubmit();
  });
  examples.append(button);
}
