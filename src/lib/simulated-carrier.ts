import type { CarrierCode, ShipmentStatus } from "@/types/commerce";

export const SHIPMENT_STATUS_FLOW: ShipmentStatus[] = [
  "label_created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivered",
];

export const ALL_SHIPMENT_STATUSES: ShipmentStatus[] = [
  "label_created",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delayed",
  "exception",
  "returned_to_sender",
];

export const DEFAULT_SHIPMENT_DESCRIPTIONS: Record<ShipmentStatus, string> = {
  label_created: "Shipping label generated and awaiting carrier pickup.",
  picked_up: "Package scanned and picked up by carrier from fulfillment hub.",
  in_transit: "In transit between regional carrier sortation facilities.",
  out_for_delivery: "Out for final delivery with local carrier courier.",
  delivered: "Delivered cleanly to recipient shipping address.",
  delayed: "Carrier transit delay reported due to weather or routing hold.",
  exception: "Delivery exception recorded — address or access verification needed.",
  returned_to_sender: "Shipment returning to origin fulfillment hub.",
};

/**
 * Deterministically generates realistic US carrier tracking formats.
 */
export function generateTrackingNumber(
  carrier: CarrierCode,
  seed: number
): string {
  const safeSeed = Math.abs(Math.trunc(seed)) + 101;
  const partA = String((safeSeed * 7919) % 100000).padStart(5, "0");
  const partB = String((safeSeed * 6971 + 4321) % 100000).padStart(5, "0");

  switch (carrier) {
    case "USPS":
      return `940011189922${partA}${partB}`;
    case "UPS":
      return `1Z999AA101${partA.slice(0, 3)}${partB}`;
    case "FedEx":
      return `78${partA}${partB}`;
    case "DHL":
      return `${partA}${partB}`;
  }
}

export interface NextShipmentStep {
  nextStatus: ShipmentStatus;
  location: string;
  description: string;
}

/**
 * Returns the next logical progression step for an active shipment.
 * Returns null for terminal statuses (delivered, returned_to_sender).
 */
export function getNextShipmentStep(
  currentStatus: ShipmentStatus,
  carrier: CarrierCode,
  originLocation = "Newark, NJ",
  destinationLocation = "Destination Metro Hub"
): NextShipmentStep | null {
  switch (currentStatus) {
    case "label_created":
      return {
        nextStatus: "picked_up",
        location: originLocation,
        description: `${carrier} driver scanned and picked up package from ${originLocation}.`,
      };
    case "picked_up":
      return {
        nextStatus: "in_transit",
        location: "Regional Sortation Facility",
        description: `Departed ${carrier} regional hub — en route to destination.`,
      };
    case "in_transit":
    case "delayed":
    case "exception":
      return {
        nextStatus: "out_for_delivery",
        location: destinationLocation,
        description: `Arrived at ${destinationLocation} and out for delivery.`,
      };
    case "out_for_delivery":
      return {
        nextStatus: "delivered",
        location: destinationLocation,
        description: `Delivered to recipient front door (${destinationLocation}).`,
      };
    case "delivered":
    case "returned_to_sender":
      return null;
  }
}
