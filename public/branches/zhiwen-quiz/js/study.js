// Keep selections in original keys so toggling the setting never changes the answer.
export function shuffledKeys(options, random = Math.random) {
	const keys = options.map((option) => option.key);
	for (let i = keys.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[keys[i], keys[j]] = [keys[j], keys[i]];
	}
	if (keys.length > 1 && keys.every((key, i) => key === options[i].key)) keys.push(keys.shift());
	return keys;
}

export function displayOptions(question, keys) {
	const { options } = question;
	if (!keys || keys.length !== options.length) return options;
	const byKey = new Map(options.map((item) => [item.key, item]));
	if (keys.some((key) => !byKey.has(key))) return options;
	return keys.map((key, index) => ({ ...byKey.get(key), label: options[index].key }));
}

// Ignore prose punctuation, preserving signs, decimal points and coordinate symbols.
function cleanAnswer(text) {
	return String(text ?? "").normalize("NFKC").toLowerCase()
		.replace(/[\s,。!?、;:“”‘’()【】《》|]+/gu, "").replace(/\.(?!\d)/g, "");
}

export function blankMatches(value, group) {
	const actual = cleanAnswer(value);
	return Boolean(actual) && group.accepted.some((answer) => cleanAnswer(answer) === actual);
}

export function gradeWritten(question, text) {
	const actual = cleanAnswer(text);
	const groups = (question.keywords || []).flat().filter((group) => group.some(cleanAnswer));
	if (!groups.length) {
		const expected = cleanAnswer(question.answerText);
		return expected ? { correct: actual === expected, exact: true } : null;
	}
	const terms = groups.map((group) => {
		const found = group.find((term) => cleanAnswer(term) && actual.includes(cleanAnswer(term)));
		return { label: found || group[0], hit: Boolean(found) };
	});
	const hits = terms.filter((term) => term.hit).length;
	return {
		correct: hits / terms.length >= 0.8,
		score: Math.round(hits / terms.length * 100),
		hits,
		terms,
	};
}
