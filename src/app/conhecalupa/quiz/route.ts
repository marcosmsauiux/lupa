import { lupaQuiz } from '@/lib/lupa/quiz'

export const runtime='nodejs'

export async function GET() {
  return lupaQuiz()
}
