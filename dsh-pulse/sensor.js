// Observations from a text stream only. No token IDs, logits, screen images or user data are stored.
export const TTL = 80
export function sensor() {
  let prev, gap = 16, count = 0
  return (tail, size, now) => {
    if (prev !== undefined) gap = .65 * gap + .35 * Math.min(200, Math.max(0, now - prev))
    prev = now; count++
    const line = tail.trimStart(), verb = ["press", "scroll", "fill"].find(w => w.startsWith(line) || line.startsWith(w+" "))
    if (!verb || line.length === 0) return
    const rest = line.slice(verb.length), m = /^ (\d{0,2})(?: (.*))?$/u.exec(rest)
    if (rest && !m) return
    // The size and cadence of an incomplete line are observable; its future is not.
    return [+ (verb === "press"), + (verb === "scroll"), + (verb === "fill"),
      Math.min(1,line.length / verb.length), + (rest.length > 0), (m?.[1].length || 0) / 2,
      Math.min(1, (m?.[2]?.length || 0) / 14), Math.min(1, size / 6),
      Math.min(1, gap / 65), Math.min(1, count / 10)]
  }
}

export function score(x, weights, h = new Float64Array(8)) {
  let y = weights[96]
  for (let j = 0; j < 8; j++) {
    let z = weights[80+j]
    for (let k = 0; k < 10; k++) z += x[k] * weights[j*10+k]
    h[j] = Math.tanh(z)
    y += h[j] * weights[88+j]
  }
  return 1 / (1 + Math.exp(-y))
}

// A hint can only start a single read. Nothing emitted here can authorize an action.
export function hintStream(policy, weights, threshold, notify) {
  const sample = sensor()
  let sent = false
  return (tail,size,now) => {
    if (sent || policy === "off") return
    const x = sample(tail,size,now)
    if (!x) return
    const ready = policy === "early" ? true : policy === "rule" ?
      /^(?:press |scroll [1-9]\d? |fill [1-9]\d? .{4})/u.test(tail.trimStart()) :
      policy === "net" && score(x,weights) >= threshold
    if (ready) {sent = true; notify()}
  }
}
