import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/auth/guards";
import {
  deleteNotification,
  getNotifications,
  markAllNotificationsAsRead,
  markAsRead,
} from "@/lib/actions/notification";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get("limit") || 30);
    const res = await getNotifications(limit);
    return NextResponse.json(res, { status: res.success ? 200 : 401 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.markAll) {
      const res = await markAllNotificationsAsRead();
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }
    if (!body?.id) {
      return NextResponse.json({ success: false, error: "Notification id required" }, { status: 400 });
    }
    const res = await markAsRead(String(body.id));
    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Notification id required" }, { status: 400 });
    }
    const res = await deleteNotification(id);
    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
