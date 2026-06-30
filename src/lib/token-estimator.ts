export function estimateTokenCount(text: string): number {
  if (!text) return 0
  // Estimativa rápida para português/inglês (~4 chars por token).
  return Math.ceil(text.length / 4)
}

export function truncateByEstimatedTokens(text: string, maxTokens: number): string {
  if (!text || maxTokens <= 0) return ''
  const maxChars = Math.max(1, maxTokens * 4)
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}...`
}
