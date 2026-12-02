import { NextResponse } from 'next/server'
import { lupaApp } from '@/lib/lupa/app'
import { originFor } from '@/lib/lupa/server'

export const runtime='nodejs'

export async function GET(req:Request) {
  const response=await lupaApp(req)
  return response ?? NextResponse.redirect(new URL('/lupaapp/entrar?mode=login',originFor(req)),303)
}
