import {
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
  Truck,
} from "lucide-react";

const TRUST_ITEMS = [
  {
    icon: Truck,
    title: "US Multi-Warehouse Dispatch",
    description: "Ships from NJ, TX & NV",
  },
  {
    icon: RotateCcw,
    title: "30-Day Hassle-Free Returns",
    description: "Instant RMA workflow",
  },
  {
    icon: ShieldCheck,
    title: "Verified Stock Accuracy",
    description: "Real-time warehouse inventory",
  },
  {
    icon: MessageSquareText,
    title: "Smart Shopping Support",
    description: "24/7 AI & human assistance",
  },
] as const;

export function TrustStrip() {
  return (
    <section
      aria-label="ShopMate service guarantees"
      className="border-y border-zinc-200 bg-white"
    >
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {TRUST_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="flex items-start gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-indigo-600">
                  <Icon className="size-4.5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-zinc-900">
                    {item.title}
                  </p>
                  <p className="text-xs text-zinc-600">{item.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
