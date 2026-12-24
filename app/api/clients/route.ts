import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/clients";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({
  name: z.string(), vatNumber: z.string().optional(), address: z.string().optional(),
  contactPerson: z.string().optional(), phone: z.string().optional(), email: z.string().optional(),
});

// POST /api/clients  => إضافة عميل جديد
export async function POST(req: Request) {
  try {
    await requirePerm("clients.manage");
    return NextResponse.json(await createClient(body.parse(await req.json())), { status: 201 });
  } catch (e) { return handleError(e); }
}
