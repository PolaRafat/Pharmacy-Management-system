export interface Product {
  id: string;
  name_ar: string;
  brand: string | null;
  size: string | null;
  form: string | null;
  cat: string | null;
  price: number;
  tags: string | null;
  medicine_id: string | null;
  stock: number | null;
  inStock: boolean;
  rating: number | null;
  ratingCount: number | null;
  compareAt: number | null;
  createdAt: string;
}

export interface Category {
  id: string;
  name_en: string;
  name_ar: string;
}

export interface CartLine {
  id: string;
  qty: number;
}

export interface DeliveryRules {
  fee: number;
  freeOver: number;
  minOrder: number;
  minutes: number;
}

export interface OrderRow {
  id: string;
  no: string;
  customer_id: string | null;
  customer_name: string | null;
  phone: string | null;
  address_line: string | null;
  address_area: string | null;
  address_city: string | null;
  note: string | null;
  subtotal: number;
  delivery_fee: number;
  total: number;
  payment: string;
  status: string;
  stock_moved: boolean;
  created_at: string;
  lines?: number;
}

export interface OrderItemRow {
  order_id: string;
  product_id?: string | null;
  medicine_id: string | null;
  name: string;
  price: number;
  qty: number;
  line_total: number;
}
