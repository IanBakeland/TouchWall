// The launcher page: draws the choice and the state it gets from the launcher (window.launcher, from
// preload.cjs). It decides nothing itself: the main process starts, stops and refuses.

const $ = (id) => document.getElementById(id);
const PHASE = { starting: 'is starting…', running: 'is running.', stopping: 'is stopping…' };
let current = null;

function draw(state) {
	current = state;
	const busy = state.phase !== 'idle';
	const running = state.experiences.find((e) => e.id === state.id);

	for (const e of state.experiences) {
		const card = document.querySelector(`[data-id="${e.id}"]`);
		const button = card.querySelector('.start');
		card.classList.toggle('current', e.id === state.id);
		button.disabled = busy;
		button.textContent = e.id === state.id && state.phase === 'starting' ? 'Starting…' : 'Start';
	}

	$('status').hidden = !busy;
	if (busy) $('status-text').textContent = `${running.name} ${PHASE[state.phase]} ${state.shortcut} returns here.`;
	$('stop').disabled = state.phase === 'stopping';

	$('error').hidden = !state.error;
	$('error-text').textContent = state.error ?? '';
	$('error-folder').hidden = !state.failed;
	// a low window: what just changed stays in view
	if (busy || state.error) (state.error ? $('error') : $('status')).scrollIntoView({ block: 'nearest' });
}

function build(state) {
	const list = $('experiences');
	state.experiences.forEach((e, i) => {
		const card = $('card').content.firstElementChild.cloneNode(true);
		card.dataset.id = e.id;
		card.querySelector('img').src = `${e.id}.jpg`;
		card.querySelector('.number').textContent = String(i + 1).padStart(2, '0');
		card.querySelector('.input').textContent = e.input;
		card.querySelector('h2').textContent = e.name;
		card.querySelector('p').textContent = e.text;
		card.querySelector('.start').setAttribute('aria-label', `Start ${e.name}`);
		card.querySelector('.start').addEventListener('click', () => start(e.id));
		list.append(card);
	});
	$('hint').textContent = `1 · 2 · 3 start · ${state.shortcut} returns here from an experience`;
}

async function start(id) {
	const result = await window.launcher.start(id);
	if (!result.ok && result.error) draw({ ...current, error: result.error });
}

$('stop').addEventListener('click', () => window.launcher.stop());
$('error-folder').addEventListener('click', () => current?.failed && window.launcher.folder(current.failed));
addEventListener('keydown', (e) => {
	const chosen = current?.experiences[Number(e.key) - 1];
	if (chosen && current.phase === 'idle' && !e.repeat) start(chosen.id);
});

window.launcher.state().then((state) => {
	build(state);
	draw(state);
	window.launcher.onState(draw);
});
