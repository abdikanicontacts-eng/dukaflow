import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import QRCode from 'qrcode';
import { formatMoney } from './currency';

export function exportToCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportToExcel(filename: string, sheetName: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 30));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width: 160 });
}

export interface ReceiptData {
  businessName: string;
  businessPhone?: string | null;
  businessAddress?: string | null;
  receiptNumber: string;
  createdAt: string;
  currency: string;
  decimals?: number;
  customerName?: string | null;
  paymentMethod: string;
  items: Array<{
    product_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  changeGiven: number;
  footerMessage?: string | null;
}

export async function downloadReceiptPdf(data: ReceiptData) {
  const doc = new jsPDF({ unit: 'mm', format: [80, 210] });
  const dec = data.decimals ?? 2;
  let y = 10;

  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(data.businessName, 40, y, { align: 'center' });
  y += 5;

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  if (data.businessAddress) {
    doc.text(data.businessAddress, 40, y, { align: 'center' });
    y += 4;
  }
  if (data.businessPhone) {
    doc.text(data.businessPhone, 40, y, { align: 'center' });
    y += 4;
  }

  y += 2;
  doc.line(5, y, 75, y);
  y += 5;

  doc.text(`Receipt: ${data.receiptNumber}`, 5, y);
  y += 4;
  doc.text(`Date: ${new Date(data.createdAt).toLocaleString()}`, 5, y);
  y += 4;
  if (data.customerName) {
    doc.text(`Customer: ${data.customerName}`, 5, y);
    y += 4;
  }
  doc.text(`Payment: ${data.paymentMethod.toUpperCase()}`, 5, y);
  y += 4;

  doc.line(5, y, 75, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.text('Item', 5, y);
  doc.text('Qty', 45, y, { align: 'right' });
  doc.text('Total', 75, y, { align: 'right' });
  y += 4;
  doc.setFont('helvetica', 'normal');

  for (const item of data.items) {
    const label = item.product_name.slice(0, 22);
    doc.text(label, 5, y);
    doc.text(String(item.quantity), 45, y, { align: 'right' });
    doc.text(formatMoney(item.line_total, data.currency, { decimals: dec }), 75, y, { align: 'right' });
    y += 4.5;
  }

  y += 1;
  doc.line(5, y, 75, y);
  y += 5;

  const row = (label: string, val: number, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(label, 5, y);
    doc.text(formatMoney(val, data.currency, { decimals: dec }), 75, y, { align: 'right' });
    y += 4.5;
  };

  row('Subtotal', data.subtotal);
  if (data.discountAmount > 0) row('Discount', -data.discountAmount);
  if (data.taxAmount > 0) row('Tax', data.taxAmount);
  row('TOTAL', data.totalAmount, true);
  row('Paid', data.amountPaid);
  if (data.changeGiven > 0) row('Change', data.changeGiven);
  if (data.balanceDue > 0) row('Balance Due', data.balanceDue, true);

  y += 3;
  try {
    const qr = await generateQrDataUrl(`DUKAFLOW:${data.receiptNumber}:${data.totalAmount}`);
    doc.addImage(qr, 'PNG', 27, y, 26, 26);
    y += 30;
  } catch {
    // Skip QR if canvas unavailable
  }

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(data.footerMessage || 'Thank you for your business!', 40, y, { align: 'center' });
  doc.save(`Receipt-${data.receiptNumber}.pdf`);
}

export function downloadFinancialReportPdf(
  businessName: string,
  currency: string,
  decimals: number,
  metrics: Record<string, number>
) {
  const doc = new jsPDF();
  let y = 20;
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text(`${businessName} — Financial Summary`, 14, y);
  y += 8;
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated ${new Date().toLocaleString()} · Operating Currency: ${currency}`, 14, y);
  y += 10;

  const rows: Array<[string, number]> = [
    ['Net Sales Revenue', metrics.netRevenue || 0],
    ['Cost of Goods Sold (COGS)', metrics.cogs || 0],
    ['Gross Profit', metrics.grossProfit || 0],
    ['Operating Expenses', metrics.operatingExpenses || 0],
    ['Estimated Net Profit', metrics.netProfit || 0],
    ['Cash Collected', metrics.cashCollected || 0],
    ['Outstanding Customer Debt', metrics.customerDebt || 0],
    ['Unpaid Supplier Debt', metrics.supplierDebt || 0],
    ['Inventory Valuation (Cost Basis)', metrics.inventoryValue || 0],
  ];

  doc.setFontSize(11);
  for (const [label, val] of rows) {
    doc.text(label, 14, y);
    doc.text(formatMoney(val, currency, { decimals }), 196, y, { align: 'right' });
    doc.line(14, y + 2, 196, y + 2);
    y += 10;
  }
  doc.save(`${businessName.replace(/\s+/g, '_')}_Financial_Report.pdf`);
}
