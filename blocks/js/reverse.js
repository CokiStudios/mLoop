// «Callback»: the steps of a program the other way round, like a traffic light
// going yellow, green, red. A step ends when everything it turned on is off.
// Los pasos al revés: cada paso termina cuando apaga lo que encendió.

const depthOf = line => [...line.replace(/"(\\.|[^"\\])*"|\/\/.*/g, '')].reduce((d, c) => d + (c === '{') - (c === '}'), 0);

// What a line leaves on or off: [what, on]
function switches(line) {
  const found = [];
  for (const [, pin, level] of line.matchAll(/pin\.write\(\s*([\w.]+)\s*,\s*(HIGH|LOW)\s*\)/g)) found.push([pin, level === 'HIGH']);
  for (const [, level] of line.matchAll(/\bled\(\s*(HIGH|LOW)\s*\)/g)) found.push(['led', level === 'HIGH']);
  for (const [, pin, note] of line.matchAll(/\btone\(\s*([\w.]+)\s*,\s*([^,)]+)/g)) found.push(['tone' + pin, note.trim() !== '0']);
  return found;
}

// The new code, or null when there is nothing to turn around
export function reverse(code) {
  const lines = code.split('\n');
  const first = lines.findIndex(l => /^(loop|repeat\s.+)\s*\{\s*$/.test(l));
  if (first < 0) return null;
  let depth = 1, last = first + 1;
  for (; last < lines.length; last++) if ((depth += depthOf(lines[last])) === 0) break;
  if (depth) return null;

  const steps = [], on = new Set();
  let step = [], inner = 0;
  for (const line of lines.slice(first + 1, last)) {
    step.push(line);
    inner += depthOf(line);
    for (const [what, lit] of switches(line)) lit ? on.add(what) : on.delete(what);
    // a comment or a blank line goes with what follows
    if (!inner && !on.size && line.trim() && !line.trim().startsWith('//')) { steps.push(step); step = []; }
  }
  // a pause after switching off belongs to that step
  for (let i = steps.length - 1; i > 0; i--)
    if (steps[i].every(l => /^\s*sleep(_ms|_us)?\(.*\)\s*$/.test(l))) steps.splice(i - 1, 2, [...steps[i - 1], ...steps[i]]);
  if (step.length) steps.push(step);
  if (steps.length < 2) return null;
  return [...lines.slice(0, first + 1), ...steps.reverse().flat(), ...lines.slice(last)].join('\n');
}
