// Only the human command can arm this projection. The JS guest never sees the
// panel stream, frame pixels, window title, control text or native identifiers.
export class PanelFeed {
  #epoch
  #window = false
  #ticket
  #listener
  #generation = 0

  revoke() {
    this.#generation++
    this.#ticket?.revoke()
    this.#ticket = this.#listener = undefined
  }

  event(msg) {
    if (msg.kind === "cut") {
      this.revoke()
      this.#epoch = msg.id
      this.#window = false
    } else if (msg.kind === "state") {
      this.#window = msg.mode === "window" && msg.stage !== "stopped"
      if (!this.#window) this.revoke()
    } else if (msg.kind === "observe" && this.#listener) {
      if (!this.#window || msg.id !== this.#epoch || !Number.isFinite(msg.delta) ||
          msg.delta < 0 || msg.delta > 1 || !Number.isFinite(msg.workMs) || msg.workMs < 0) {
        this.revoke()
        return
      }
      const at = performance.now() - msg.workMs
      if (at < this.#listener.since) return
      this.#listener.send({seq: msg.seq, at, observation: {delta:msg.delta,workMs:msg.workMs}})
    }
  }

  async allow(agent, offer) {
    if (!this.#window || !Number.isSafeInteger(this.#epoch)) throw Error("请先在采样面板选择并预览窗口。")
    this.revoke()
    const generation = this.#generation
    const ticket = await offer(agent, {
      label:"Pulse preview metrics", fields:"delta: changed grid fraction (0..1); workMs: local capture cost. No pixels or text. Time excludes pipe transport.",
      leaseMs:60000, maxAgeMs:120, maxGapMs:750
    }, send => {
      if (generation !== this.#generation) throw Error("Preview changed")
      this.#listener = {send,since:performance.now()}
      return () => { if (this.#listener?.send === send) this.#listener = undefined }
    })
    if (generation !== this.#generation) {
      ticket.revoke()
      throw Error("预览已变化，请重新选择。")
    }
    this.#ticket = ticket
  }
}
