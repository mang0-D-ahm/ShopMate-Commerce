"use client";

import {
  CheckCircle2,
  Clock,
  Package,
  Truck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-zinc-50 px-4 py-12">
      <Card className="w-full max-w-lg bg-white shadow-sm">
        <CardHeader className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-indigo-600 uppercase">
            <Package className="size-4" />
            <span>Design System Verification</span>
          </div>
          <CardTitle className="text-xl font-semibold tracking-tight text-zinc-900">
            ShopMate Commerce — Step 1 Ready
          </CardTitle>
          <CardDescription className="text-sm text-zinc-600">
            Core Next.js App Router scaffold, Zinc &amp; Indigo-600 design
            tokens, Inter &amp; Geist Mono typography, and shadcn/ui primitives
            are configured.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-zinc-600">
                  Inter UI Typography
                </p>
                <p className="text-sm font-medium text-zinc-900">
                  Crisp surfaces, hairline borders, and high-contrast charcoal
                  type.
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-medium text-zinc-600">Order ID</p>
                <p className="font-mono text-sm font-semibold tracking-tight text-zinc-900">
                  SM-100245
                </p>
              </div>
            </div>
          </div>

          <Separator />

          <div className="space-y-2.5">
            <p className="text-xs font-medium tracking-wide text-zinc-600 uppercase">
              Semantic Status Badges
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="emerald">
                <CheckCircle2 className="size-3" />
                Delivered
              </Badge>
              <Badge variant="amber">
                <Clock className="size-3" />
                Processing
              </Badge>
              <Badge variant="sky">
                <Truck className="size-3" />
                In Transit
              </Badge>
              <Badge variant="rose">
                <XCircle className="size-3" />
                Cancelled
              </Badge>
            </div>
          </div>
        </CardContent>

        <CardFooter className="justify-between bg-zinc-50/60">
          <span className="font-mono text-xs text-zinc-600">
            radius: 0.625rem · zinc-50 / white
          </span>
          <Button
            onClick={() =>
              toast.success("ShopMate Commerce tokens active", {
                description: "Order SM-100245 verified with Sonner & shadcn/ui.",
              })
            }
          >
            Verify Theme &amp; Toast
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
