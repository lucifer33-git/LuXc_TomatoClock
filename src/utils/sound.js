/**
 * 计时结束提示音
 * 使用 Web Audio 现场合成一段轻短的琶音，无需额外音频资源文件。
 * 专注结束用上行音（完成感），休息结束用下行音（收束感）。
 */
export function playChime(kind = 'focus') {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext
    if (!AudioCtor) return

    const ctx = new AudioCtor()
    const now = ctx.currentTime
    const notes = kind === 'focus' ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25]

    notes.forEach((frequency, index) => {
      const startAt = now + index * 0.16
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()

      oscillator.type = 'sine'
      oscillator.frequency.value = frequency

      // 快速起音 + 自然衰减，听感柔和不突兀
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.16, startAt + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.5)

      oscillator.connect(gain)
      gain.connect(ctx.destination)
      oscillator.start(startAt)
      oscillator.stop(startAt + 0.55)
    })

    // 播放完毕后主动释放音频上下文
    window.setTimeout(() => ctx.close().catch(() => {}), 1600)
  } catch {
    // 音频不可用时静默忽略，不影响计时主流程
  }
}
