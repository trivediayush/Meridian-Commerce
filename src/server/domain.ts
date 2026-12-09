import { z } from 'zod';

export const createProductSchema = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,40}$/, 'SKU must be 4-40 uppercase letters, digits, or hyphens'),
  name: z.string().trim().min(3, 'Product name must be at least 3 characters').max(180),
  category: z.string().trim().min(2, 'Category is required').max(80),
  unitPriceCents: z
    .number()
    .int()
    .min(100, 'Unit price must be at least $1.00')
    .max(100_000_000, 'Unit price exceeds limit'),
  warehouseZone: z.string().trim().min(2).max(32).default('US-EAST-A1'),
  initialStock: z.number().int().min(0, 'Initial stock cannot be negative').max(100_000).default(25),
  reorderPoint: z.number().int().min(0).max(10_000).default(10),
});

export const restockSchema = z.object({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,40}$/),
  delta: z.number().int().min(1, 'Restock quantity must be at least 1').max(50_000),
});

export const createOrderSchema = z.object({
  customerEmail: z.string().trim().email('Valid corporate email is required').max(255),
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,40}$/, 'Select a valid product SKU'),
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(500, 'Max 500 units per order'),
  paymentMethod: z.enum(['ACH-CORPORATE', 'WIRE-NET30', 'CORP-CARD']).default('ACH-CORPORATE'),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export const toggleRunbookSchema = z.object({
  stepId: z.string().trim().min(2).max(80),
  completed: z.boolean(),
});

export type StockHealth = 'NOMINAL' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export function evaluateStockHealth(availableQty: number, reorderPoint: number): StockHealth {
  if (availableQty <= 0) return 'OUT_OF_STOCK';
  if (availableQty <= reorderPoint) return 'LOW_STOCK';
  return 'NOMINAL';
}

export function calculateOrderTotalCents(unitPriceCents: number, quantity: number): number {
  if (!Number.isInteger(unitPriceCents) || unitPriceCents <= 0) {
    throw new Error('Unit price must be a positive integer in cents');
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('Quantity must be a positive integer');
  }
  return unitPriceCents * quantity;
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function computeRunbookProgress(completedIds: string[], totalSteps: number): {
  completedCount: number;
  totalSteps: number;
  percent: number;
} {
  const uniqueCount = new Set(completedIds).size;
  const clamped = Math.min(uniqueCount, Math.max(0, totalSteps));
  const percent = totalSteps > 0 ? Math.round((clamped / totalSteps) * 100) : 0;
  return { completedCount: clamped, totalSteps, percent };
}
