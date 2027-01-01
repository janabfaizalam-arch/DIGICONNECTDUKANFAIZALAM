"use client";

import { useEffect } from "react";

import { autoEnrollPush } from "@/lib/push/admin-push-client";

/**
 * Customer application updates as phone/desktop notifications, with nothing to
 * set up: the browser's Allow prompt appears on the customer's first tap, and
 * devices that already allowed are registered silently. Renders nothing.
 */
export function CustomerPushAutoEnroll() {
  useEffect(() => autoEnrollPush("customer"), []);
  return null;
}
