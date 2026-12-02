import { NextRequest } from 'next/server'
import { GET as confirmAccount, POST as confirmAccountPost } from '@/app/lupa/confirmar/route'

export async function GET(req:NextRequest) {
  return confirmAccount(req)
}

export async function POST(req:NextRequest) {
  return confirmAccountPost(req)
}
