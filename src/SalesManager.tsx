
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { supabase } from './supabase';
import { useLanguage } from './i18n';
import { cacheCatalogue, getPendingSales, readCatalogue, removePendingSale, savePendingSale, type PendingOfflineSale } from './offlineStore';

type Props = {
  companyId: string;
  branchId: string;
  currency: string;
};

type ColorVariant = { id: string; color_name: string; color_hex: string; stock: number; warehouseStock?: number };

type Product = {
  id: string;
  product_name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  selling_price: number;
  tax_rate: number;
  track_stock: boolean;
  stock: number;
  warehouseStock?: number;
  colorVariants?: ColorVariant[];
};

type Customer = {
  id: string;
  full_name: string;
  phone: string | null;
};

type CartItem = {
  product: Product;
  quantity: number;
  colorOptionId?: string;
  colorName?: string;
  variantStock?: number;
};

type Sale = {
  id: string;
  bill_number: string;
  sale_date: string;
  total_amount: number;
  paid_amount: number;
  due_amount: number;
  status: string;
  customer_id: string | null;
};

const paymentMethods = ['cash', 'bank', 'card', 'wallet', 'cheque', 'other'];

const styles: Record<string, CSSProperties> = {
  page: { display: 'grid', gap: 20, color: '#172438' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  title: { fontSize: 25, fontWeight: 800, margin: 0 },
  muted: { color: '#718096', fontSize: 13 },
  tabs: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  tab: { border: '1px solid #DCE1E8', borderRadius: 9, padding: '10px 16px', background: '#fff', color: '#26364D', cursor: 'pointer', fontWeight: 700 },
  activeTab: { background: '#172438', color: '#fff', borderColor: '#172438' },
  panel: { background: '#fff', border: '1px solid #E5E8ED', borderRadius: 14, padding: 20, minWidth: 0 },
  input: { width: '100%', padding: '11px 12px', border: '1px solid #D7DDE5', borderRadius: 8, background: '#fff', color: '#172438', boxSizing: 'border-box' },
  label: { display: 'block', fontSize: 12, fontWeight: 700, color: '#59677B', marginBottom: 6 },
  button: { border: 0, borderRadius: 8, padding: '11px 16px', background: '#172438', color: '#fff', fontWeight: 700, cursor: 'pointer' },
  goldButton: { border: 0, borderRadius: 8, padding: '11px 16px', background: '#B18A42', color: '#fff', fontWeight: 800, cursor: 'pointer' },
  secondaryButton: { border: '1px solid #DCE1E8', borderRadius: 8, padding: '9px 12px', background: '#fff', color: '#26364D', cursor: 'pointer', fontWeight: 700 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12 },
  product: { border: '1px solid #E4E8ED', borderRadius: 10, padding: 13, background: '#fff', display: 'grid', gap: 8 },
  tableWrap: { overflowX: 'auto', width: '100%' },
  table: { width: '100%', borderCollapse: 'collapse', minWidth: 650 },
  th: { textAlign: 'left', padding: 12, background: '#F4F2ED', color: '#45536A', fontSize: 12, whiteSpace: 'nowrap' },
  td: { padding: 12, borderBottom: '1px solid #ECEFF2', fontSize: 13 },
  total: { display: 'flex', justifyContent: 'space-between', gap: 15, padding: '8px 0', fontSize: 14 },
  error: { padding: 12, borderRadius: 8, background: '#FFF0F0', color: '#A32D2D', fontSize: 13 },
  success: { padding: 12, borderRadius: 8, background: '#EAF8EF', color: '#247443', fontSize: 13 },
};

export default function SalesManager({ companyId, branchId, currency }: Props) {
  const { language } = useLanguage();
  const ne = language === 'ne';

  const tr = (english: string, nepali: string) =>
    ne ? nepali : english;

  const locale = ne ? 'ne-NP' : 'en-IN';

  const [tab, setTab] = useState<'new' | 'history' | 'cash-close'>('new');
  const [cashExpected, setCashExpected] = useState(0);
  const [cashCounted, setCashCounted] = useState('');
  const [cashNotes, setCashNotes] = useState('');
  const [cashClosing, setCashClosing] = useState<any>(null);
  const [cashCloseLoading, setCashCloseLoading] = useState(false);
  const [cashCloseSaving, setCashCloseSaving] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [saleItems, setSaleItems] = useState<any[]>([]);
  const [saleCostItems, setSaleCostItems] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [lastBill, setLastBill] = useState<any>(null);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [pendingSerialSale, setPendingSerialSale] = useState<{id:string;bill_number:string;items:{product_id:string;product_name:string;quantity:number}[]}|null>(null);
  const [serialScan, setSerialScan] = useState('');
  const [serialAssigned, setSerialAssigned] = useState<Record<string,number>>({});
  const [serialSaving, setSerialSaving] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);

  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');

  const money = (value: number) =>
    `${currency} ${Number(value || 0).toLocaleString(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  function paymentLabel(method: string) {
    const labels: Record<string, [string, string]> = {
      cash: ['Cash', 'नगद'],
      bank: ['Bank Transfer', 'बैंक ट्रान्सफर'],
      card: ['Card', 'कार्ड'],
      wallet: ['Digital Wallet', 'डिजिटल वालेट'],
      cheque: ['Cheque', 'चेक'],
      other: ['Other', 'अन्य'],
    };

    const label = labels[method.toLowerCase()];
    return label ? tr(label[0], label[1]) : method;
  }

  function statusLabel(status: string) {
    const value = status.toLowerCase();

    if (value === 'paid') return tr('Paid', 'भुक्तानी भयो');
    if (value === 'partial') return tr('Partially Paid', 'आंशिक भुक्तानी');
    if (value === 'unpaid') return tr('Unpaid', 'भुक्तानी बाँकी');
    if (value === 'pending') return tr('Pending', 'विचाराधीन');
    if (value === 'completed') return tr('Completed', 'पूरा भयो');

    return status;
  }

  async function loadData() {
    setLoading(true);
    setError('');

    try {
      const [productResult, stockResult, customerResult, salesResult, colorOptionsResult, colorStockResult, warehouseResult, warehouseColorResult] =
        await Promise.all([
          supabase
            .from('products')
            .select('id,product_name,sku,barcode,unit,selling_price,tax_rate,track_stock')
            .eq('company_id', companyId)
            .eq('is_active', true)
            .order('product_name'),

          supabase
            .from('branch_inventory')
            .select('product_id,quantity_on_hand')
            .eq('company_id', companyId)
            .eq('branch_id', branchId),

          supabase
            .from('customers')
            .select('id,full_name,phone')
            .eq('company_id', companyId)
            .eq('is_active', true)
            .order('full_name'),

          supabase
            .from('sales')
            .select('*')
            .eq('company_id', companyId)
            .eq('branch_id', branchId)
            .order('created_at', { ascending: false })
            .limit(100),

          supabase.from('product_color_options').select('id,product_id,color_name,color_hex').eq('company_id', companyId),
          supabase.from('product_color_inventory').select('color_option_id,quantity_on_hand').eq('company_id', companyId).eq('location_type', 'branch').eq('branch_id', branchId),
          supabase.from('warehouse_inventory').select('product_id,quantity_on_hand').eq('company_id',companyId).in('warehouse_id', (await supabase.from('warehouses').select('id').eq('company_id',companyId).eq('branch_id',branchId)).data?.map((w:any)=>w.id)||[]),
          supabase.from('product_color_inventory').select('color_option_id,quantity_on_hand').eq('company_id',companyId).eq('location_type','warehouse').in('warehouse_id',(await supabase.from('warehouses').select('id').eq('company_id',companyId).eq('branch_id',branchId)).data?.map((w:any)=>w.id)||[]),
        ]);

      if (productResult.error) throw productResult.error;
      if (stockResult.error) throw stockResult.error;
      if (customerResult.error) throw customerResult.error;
      if (salesResult.error) throw salesResult.error;
      if (colorOptionsResult.error) throw colorOptionsResult.error;
      if (colorStockResult.error) throw colorStockResult.error;
      if (warehouseResult.error) throw warehouseResult.error;
      if (warehouseColorResult.error) throw warehouseColorResult.error;

      // Load the product costs for the sales displayed in history.
      const saleIds = (salesResult.data || []).map(
        (sale: any) => sale.id
      );

      let costItems: any[] = [];

      if (saleIds.length > 0) {
        const { data: costData, error: costError } = await supabase
          .from('sale_items')
          .select('sale_id,quantity,unit_cost')
          .eq('company_id', companyId)
          .in('sale_id', saleIds);

        if (costError) throw costError;

        costItems = costData || [];
      }

      setSaleCostItems(costItems);

      const stockMap = new Map(
        (stockResult.data || []).map((item: any) => [
          item.product_id,
          Number(item.quantity_on_hand || 0),
        ])
      );

      const colorStockMap = new Map((colorStockResult.data || []).map((row: any) => [row.color_option_id, Number(row.quantity_on_hand || 0)]));
      const warehouseColorMap = new Map((warehouseColorResult.data || []).map((row:any)=>[row.color_option_id,Number(row.quantity_on_hand||0)]));
      const warehouseStockMap = new Map<string,number>();
      for(const row of warehouseResult.data||[]) warehouseStockMap.set(row.product_id,(warehouseStockMap.get(row.product_id)||0)+Number(row.quantity_on_hand||0));
      const colorsByProduct = new Map<string, ColorVariant[]>();
      for (const color of colorOptionsResult.data || []) {
        const list = colorsByProduct.get(color.product_id) || [];
        list.push({ id: color.id, color_name: color.color_name, color_hex: color.color_hex, stock: Number(colorStockMap.get(color.id) || 0), warehouseStock: Number(warehouseColorMap.get(color.id)||0) });
        colorsByProduct.set(color.product_id, list);
      }
      const catalogueProducts = (productResult.data || []).map((p: any) => ({
        ...p,
        selling_price: Number(p.selling_price || 0),
        tax_rate: Number(p.tax_rate || 0),
        stock: Number(stockMap.get(p.id) || 0),
        warehouseStock: Number(warehouseStockMap.get(p.id)||0),
        colorVariants: colorsByProduct.get(p.id) || [],
      }));
      setProducts(catalogueProducts);
      setCustomers(customerResult.data || []);
      await cacheCatalogue('catalogue:' + companyId + ':' + branchId, { products: catalogueProducts, customers: customerResult.data || [] });
      setSales(salesResult.data || []);
    } catch (err: any) {
      try {
        const cached = await readCatalogue<{products: Product[]; customers: Customer[]}>('catalogue:' + companyId + ':' + branchId);
        if (cached?.products?.length) {
          setProducts(cached.products);
          setCustomers(cached.customers || []);
          setMessage(tr('Offline mode: using the last saved catalogue. Stock is provisional until sync.', 'अफलाइन मोड: पछिल्लो सुरक्षित क्याटलग प्रयोग हुँदैछ। स्टक सिंक नभएसम्म अस्थायी हो।'));
        } else {
          setError(err.message || tr('No saved catalogue is available offline. Connect once to download products.', 'अफलाइन क्याटलग छैन। उत्पादन डाउनलोड गर्न इन्टरनेट जोड्नुहोस्।'));
        }
      } catch {
        setError(err.message || tr('Unable to load sales data.', 'बिक्री विवरण लोड गर्न सकिएन।'));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadData(); }, [companyId, branchId]);

  useEffect(() => {
    let active = true;
    const refreshQueue = async () => {
      try { const queued = await getPendingSales(); if (active) setPendingOfflineCount(queued.filter(x => x.companyId === companyId && x.branchId === branchId).length); } catch { /* local storage unavailable */ }
    };
    const syncQueue = async () => {
      if (!navigator.onLine) return;
      const queued = await getPendingSales();
      for (const sale of queued.filter(x => x.companyId === companyId && x.branchId === branchId)) {
        try {
          const { error: syncError } = await supabase.rpc('pos_create_sale_idempotent', {
            p_client_transaction_id: sale.clientTransactionId, p_company_id: sale.companyId,
            p_branch_id: sale.branchId, p_customer_id: sale.customerId, p_items: sale.items,
            p_paid_amount: sale.paidAmount, p_payment_method: sale.paymentMethod,
          });
          if (syncError) throw syncError;
          await removePendingSale(sale.clientTransactionId);
        } catch (syncError) {
          console.warn('LADYBUG offline sale remains queued for retry:', syncError);
          break;
        }
      }
      await refreshQueue();
      if (navigator.onLine) void loadData();
    };
    const onOnline = () => { setIsOnline(true); void syncQueue(); };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline); window.addEventListener('offline', onOffline);
    void refreshQueue(); if (navigator.onLine) void syncQueue();
    return () => { active = false; window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, [companyId, branchId]);

  async function loadCashClosing() {
    setCashCloseLoading(true); setError('');
    try {
      const now = new Date(), start = new Date(now.getFullYear(),now.getMonth(),now.getDate()), end = new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
      const businessDate = `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`;
      const [{data:rows,error:salesError},{data:closing,error:closingError}] = await Promise.all([
        supabase.from('sales').select('paid_amount,payment_method,status').eq('company_id',companyId).eq('branch_id',branchId).gte('sale_date',start.toISOString()).lt('sale_date',end.toISOString()),
        supabase.from('daily_cash_closings').select('*').eq('company_id',companyId).eq('branch_id',branchId).eq('business_date',businessDate).order('created_at',{ascending:false}).limit(1).maybeSingle()
      ]);
      if(salesError)throw salesError;if(closingError)throw closingError;
      setCashExpected((rows||[]).reduce((sum:number,sale:any)=>['cancelled','void','draft'].includes(String(sale.status||'').toLowerCase())?sum:String(sale.payment_method||'').toLowerCase()==='cash'?sum+Number(sale.paid_amount||0):sum,0));
      setCashClosing(closing||null);setCashCounted(closing?String(closing.counted_cash):'');setCashNotes(closing?.notes||'');
    }catch(err:any){setError(err.message||tr('Unable to load cash closing.','नगद मिलान लोड गर्न सकिएन।'));}
    finally{setCashCloseLoading(false);}
  }
  useEffect(()=>{if(tab==='cash-close')void loadCashClosing();},[tab,companyId,branchId]);
  async function saveCashClosing(){
    const counted=Number(cashCounted);
    if(cashCounted.trim()===''||!Number.isFinite(counted)||counted<0){setError(tr('Enter a valid counted cash amount.','गनेको नगद रकम सही लेख्नुहोस्।'));return;}
    setCashCloseSaving(true);setError('');setMessage('');
    try{
      const {data:authData,error:authError}=await supabase.auth.getUser();if(authError)throw authError;if(!authData.user)throw new Error(tr('Please sign in again.','कृपया फेरि लगइन गर्नुहोस्।'));
      const now=new Date(),businessDate=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
      const {error:saveError}=await supabase.from('daily_cash_closings').upsert({company_id:companyId,branch_id:branchId,business_date:businessDate,staff_user_id:authData.user.id,expected_cash:cashExpected,counted_cash:counted,notes:cashNotes.trim()||null},{onConflict:'company_id,branch_id,business_date,staff_user_id'});
      if(saveError)throw saveError;setMessage(tr('Daily cash closing saved.','आजको नगद मिलान सुरक्षित भयो।'));await loadCashClosing();
    }catch(err:any){setError(err.message||tr('Could not save cash closing.','नगद मिलान सुरक्षित गर्न सकिएन।'));}
    finally{setCashCloseSaving(false);}
  }

  const filteredProducts = useMemo(() => {
    const term = search.toLowerCase().trim();
    if (!term) return products;

    return products.filter(
      p =>
        p.product_name.toLowerCase().includes(term) ||
        (p.sku || '').toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term)
    );
  }, [products, search]);

  const subtotal = cart.reduce(
    (sum, item) => sum + item.product.selling_price * item.quantity,
    0
  );

  const taxTotal = cart.reduce(
    (sum, item) =>
      sum +
      (item.product.selling_price *
        item.quantity *
        item.product.tax_rate) /
        100,
    0
  );

  const total = Number((subtotal + taxTotal).toFixed(2));
  const paid = Number(paidAmount || 0);
  const due = Math.max(0, total - paid);

  // Calculate all financial totals for the loaded sales.
  const salesSummary = useMemo(() => {
    const validSales = sales.filter(
      sale =>
        !['cancelled', 'void', 'draft'].includes(
          String(sale.status || '').toLowerCase()
        )
    );

    const validSaleIds = new Set(
      validSales.map(sale => sale.id)
    );

    const totalSales = validSales.reduce(
      (sum, sale) => sum + Number(sale.total_amount || 0),
      0
    );

    const totalCost = saleCostItems.reduce((sum, item) => {
      if (!validSaleIds.has(item.sale_id)) return sum;

      return (
        sum +
        Number(item.quantity || 0) *
          Number(item.unit_cost || 0)
      );
    }, 0);

    return {
      totalSales,

      totalReceived: validSales.reduce(
        (sum, sale) => sum + Number(sale.paid_amount || 0),
        0
      ),

      totalDue: validSales.reduce(
        (sum, sale) => sum + Number(sale.due_amount || 0),
        0
      ),

      totalDiscount: validSales.reduce(
        (sum, sale) =>
          sum + Number((sale as any).discount_amount || 0),
        0
      ),

      totalCost,

      totalProfit: totalSales - totalCost,

      count: validSales.length,
    };
  }, [sales, saleCostItems]);

  function addToCart(product: Product, variant?: ColorVariant) {
    setError('');
    setMessage('');
    if (product.colorVariants?.length && !variant) {
      setError('Choose a colour before adding this SKU to the bill.');
      return;
    }
    const available = variant ? variant.stock : product.stock;
    if (product.track_stock && available <= 0) {
      setError(`${product.product_name}${variant ? ' · ' + variant.color_name : ''} is out of stock.`);
      return;
    }
    const key = product.id + ':' + (variant?.id || '');
    setCart(current => {
      const existing = current.find(item => item.product.id + ':' + (item.colorOptionId || '') === key);
      if (existing) {
        if (product.track_stock && existing.quantity + 1 > available) {
          setError(`Only ${available} pieces of ${product.product_name}${variant ? ' · ' + variant.color_name : ''} are available.`);
          return current;
        }
        return current.map(item => item.product.id + ':' + (item.colorOptionId || '') === key ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...current, { product, quantity: 1, colorOptionId: variant?.id, colorName: variant?.color_name, variantStock: variant?.stock }];
    });
  }

  function changeQuantity(itemKey: string, quantity: number) {
    const [productId, colorOptionId] = itemKey.split(':');
    if (quantity <= 0) {
      setCart(current => current.filter(item => !(item.product.id === productId && (item.colorOptionId || '') === (colorOptionId || ''))));
      return;
    }
    const item = cart.find(x => x.product.id === productId && (x.colorOptionId || '') === (colorOptionId || ''));
    const available = item?.colorOptionId ? item.variantStock ?? 0 : products.find(p => p.id === productId)?.stock ?? 0;
    if (item?.product.track_stock && quantity > available) {
      setError(`Available stock is only ${available}.`);
      return;
    }
    setError('');
    setCart(current => current.map(x => x.product.id === productId && (x.colorOptionId || '') === (colorOptionId || '') ? { ...x, quantity } : x));
  }

  async function createCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');

    if (!newCustomerName.trim()) {
      setError(tr('Enter the customer name.', 'ग्राहकको नाम लेख्नुहोस्।'));
      return;
    }

    setSaving(true);

    try {
      const { data, error: insertError } = await supabase
        .from('customers')
        .insert({
          company_id: companyId,
          full_name: newCustomerName.trim(),
          phone: newCustomerPhone.trim() || null,
        })
        .select('id,full_name,phone')
        .single();

      if (insertError) throw insertError;

      setCustomers(current => [...current, data]);
      setCustomerId(data.id);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setShowCustomerForm(false);

      setMessage(
        tr('Customer added successfully.', 'ग्राहक सफलतापूर्वक थपियो।')
      );
    } catch (err: any) {
      setError(
        err.message ||
        tr('Could not create customer.', 'ग्राहक थप्न सकिएन।')
      );
    } finally {
      setSaving(false);
    }
  }

  async function completeSale() {
    setError(''); setMessage('');
    if (!cart.length) { setError(tr('Please add at least one product.', 'कम्तीमा एउटा उत्पादन थप्नुहोस्।')); return; }
    if (!Number.isFinite(paid) || paid < 0 || paid > total) { setError(tr('Enter a valid received amount.', 'प्राप्त रकम सही रूपमा लेख्नुहोस्।')); return; }
    if (due > 0 && !customerId) { setError(tr('Select a customer before creating a bill with an unpaid balance.', 'भुक्तानी बाँकी राखेर बिल बनाउनुअघि ग्राहक छान्नुहोस्।')); return; }
    if (!window.confirm(`${tr('Complete this sale for', 'यो बिक्री पूरा गर्ने रकम')} ${money(total)}?`)) return;
    setSaving(true);
    const transactionId = crypto.randomUUID();
    const localBill = 'LOCAL-' + transactionId.slice(0, 8).toUpperCase();
    const sale: PendingOfflineSale = {
      clientTransactionId: transactionId, companyId, branchId, customerId: customerId || null,
      items: cart.map(item => ({ product_id: item.product.id, quantity: item.quantity, color_option_id: item.colorOptionId || null })),
      paidAmount: paid, paymentMethod, createdAt: new Date().toISOString(),
      billNumber: localBill, totalAmount: total,
    };
    try {
      await savePendingSale(sale);
      setPendingOfflineCount(count => count + 1);
      if (!navigator.onLine) {
        setLastBill({ bill_number: localBill, total_amount: total, paid_amount: paid, due_amount: due,
          customer_name: customers.find(c => c.id === customerId)?.full_name || tr('Walk-in Customer', 'साधारण ग्राहक'),
          items: [...cart], date: sale.createdAt, pending_sync: true });
        setProducts(current => current.map(product => {
          const sold = sale.items.find(item => item.product_id === product.id)?.quantity || 0;
          return sold ? { ...product, stock: Math.max(0, product.stock - sold), colorVariants: (product.colorVariants || []).map(v => { const qty = cart.filter(i => i.product.id === product.id && i.colorOptionId === v.id).reduce((sum, i) => sum + i.quantity, 0); return { ...v, stock: Math.max(0, v.stock - qty) }; }) } : product;
        }));
        setCart([]); setCustomerId(''); setPaidAmount(''); setPaymentMethod('cash'); setSearch(''); setPendingSerialSale(null);
        setMessage(tr('Sale saved on this device. It will sync automatically when internet returns. LOCAL bill number is temporary.', 'बिक्री यस उपकरणमा सुरक्षित भयो। इन्टरनेट आएपछि स्वतः सिंक हुनेछ। LOCAL बिल नम्बर अस्थायी हो।'));
        return;
      }
      const { data, error: saleError } = await supabase.rpc('pos_create_sale_idempotent', {
        p_client_transaction_id: transactionId, p_company_id: companyId, p_branch_id: branchId,
        p_customer_id: customerId || null, p_items: sale.items, p_paid_amount: paid, p_payment_method: paymentMethod,
      });
      if (saleError) throw saleError;
      await removePendingSale(transactionId);
      setPendingOfflineCount(count => Math.max(0, count - 1));
      setLastBill({ ...data, customer_name: customers.find(c => c.id === customerId)?.full_name || tr('Walk-in Customer', 'साधारण ग्राहक'), items: [...cart], date: new Date().toISOString() });
      const {data:autoAssigned}=await supabase.from('bag_units').select('product_id').eq('company_id',companyId).eq('sale_id',data.sale_id).eq('status','sold');
      const autoCounts:Record<string,number>={}; for(const unit of autoAssigned||[]) autoCounts[unit.product_id]=(autoCounts[unit.product_id]||0)+1;
      setPendingSerialSale({id:data.sale_id,bill_number:data.bill_number,items:Array.from(cart.reduce((map,item)=>{const current=map.get(item.product.id)||{product_id:item.product.id,product_name:item.product.product_name,quantity:0};current.quantity+=item.quantity;map.set(item.product.id,current);return map;},new Map<string,{product_id:string;product_name:string;quantity:number}>()).values())});
      setSerialAssigned(autoCounts); setSerialScan('');
      setCart([]); setCustomerId(''); setPaidAmount(''); setPaymentMethod('cash'); setSearch('');
      setMessage(`${tr('Sale completed. Bill number:', 'बिक्री पूरा भयो। बिल नम्बर:')} ${data.bill_number}`);
      await loadData();
    } catch (err: any) {
      setLastBill({ bill_number: localBill, total_amount: total, paid_amount: paid, due_amount: due,
        customer_name: customers.find(c => c.id === customerId)?.full_name || tr('Walk-in Customer', 'साधारण ग्राहक'),
        items: [...cart], date: sale.createdAt, pending_sync: true });
      setCart([]); setCustomerId(''); setPaidAmount(''); setPaymentMethod('cash'); setSearch('');
      setMessage(tr('Sale is safely stored on this device and waiting to sync. LOCAL bill number is temporary.', 'बिक्री यस उपकरणमा सुरक्षित छ र सिंक हुन पर्खिरहेको छ। LOCAL बिल नम्बर अस्थायी हो।'));
      setError(''); console.warn('LADYBUG sale queued after response/network problem:', err);
    } finally {
      setSaving(false);
      try { setPendingOfflineCount((await getPendingSales()).filter(x => x.companyId === companyId && x.branchId === branchId).length); } catch { /* ignore */ }
    }
  }

  async function assignScannedSerial() {
    if (!pendingSerialSale || !serialScan.trim()) return;
    setSerialSaving(true); setError('');
    try {
      const code = serialScan.trim().toUpperCase();
      const {data:unit,error:lookupError} = await supabase.from('bag_units')
        .select('id,product_id,serial_code').eq('company_id',companyId).eq('branch_id',branchId)
        .eq('serial_code',code).eq('status','in_stock').maybeSingle();
      if (lookupError) throw lookupError;
      if (!unit) throw new Error('Serial not found at this shop, or it has already been sold/transferred.');
      const saleItem = pendingSerialSale?.items.find(item=>item.product_id===unit.product_id);
      if (!saleItem) throw new Error('This bag product is not included on bill '+pendingSerialSale.bill_number+'.');
      const {count,error:countError}=await supabase.from('bag_units').select('id',{count:'exact',head:true})
        .eq('company_id',companyId).eq('sale_id',pendingSerialSale.id).eq('product_id',unit.product_id).eq('status','sold');
      if(countError)throw countError;
      if((count||0)>=saleItem.quantity)throw new Error('All units of this product on this bill already have serials assigned.');
      const {error:assignError}=await supabase.rpc('pos_mark_bag_unit_sold',{p_company_id:companyId,p_unit_id:unit.id,p_sale_id:pendingSerialSale.id});
      if(assignError)throw assignError;
      setSerialAssigned(current=>({...current,[unit.product_id]:(current[unit.product_id]||0)+1}));
      setSerialScan('');
      setMessage('Serial '+unit.serial_code+' assigned to '+pendingSerialSale.bill_number+'.');
    } catch(err:any) { setError(err.message||'Could not assign this bag serial.'); }
    finally { setSerialSaving(false); }
  }

  async function openSale(sale: Sale) {
    setSelectedSale(sale);
    setError('');

    const { data, error: itemError } = await supabase
      .from('sale_items')
      .select('*')
      .eq('sale_id', sale.id)
      .eq('company_id', companyId);

    if (itemError) {
      setError(itemError.message);
      return;
    }

    setSaleItems(data || []);
  }

  function printReceipt(sale?: any) {
    if (!sale) return;

    const receiptText = {
      title: tr('Sales Receipt', 'बिक्री रसिद'),
      bill: tr('Bill Number:', 'बिल नम्बर:'),
      customer: tr('Customer:', 'ग्राहक:'),
      date: tr('Date:', 'मिति:'),
      product: tr('Product', 'उत्पादन'),
      qty: tr('Qty', 'परिमाण'),
      price: tr('Price', 'मूल्य'),
      total: tr('Total', 'जम्मा'),
      noProducts: tr('No product details available', 'उत्पादन विवरण उपलब्ध छैन'),
      grandTotal: tr('Grand Total', 'कुल जम्मा'),
      amountPaid: tr('Amount Paid', 'तिरेको रकम'),
      balanceDue: tr('Balance Due', 'तिर्न बाँकी'),
      thanks: tr(
        'Thank you for shopping with D.R GLOBAL!',
        'D.R GLOBAL मा किनमेल गर्नुभएकोमा धन्यवाद!'
      ),
    };

    const escapeHtml = (value: any) =>
      String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[char] || char));

    const items = sale.items || saleItems.map((item: any) => ({
      product: {
        product_name: item.product_name_snapshot,
        sku: item.sku_snapshot,
        selling_price: Number(item.unit_price),
      },
      quantity: Number(item.quantity),
      lineTotal: Number(item.line_total),
    }));

    const rows = items.map((item: any) => {
      const name =
        (item.product?.product_name ? item.product.product_name + (item.colorName ? ' · ' + item.colorName : '') : null) ||
        (item.product_name_snapshot ? item.product_name_snapshot + (item.color_name_snapshot ? ' · ' + item.color_name_snapshot : '') : null) ||
        tr('Product', 'उत्पादन');

      const price =
        item.product?.selling_price ??
        item.unit_price ??
        0;

      const lineTotal =
        item.lineTotal ??
        item.line_total ??
        Number(price) * Number(item.quantity);

      return `
        <tr>
          <td>${escapeHtml(name)}</td>
          <td>${Number(item.quantity)}</td>
          <td>${escapeHtml(money(Number(price)))}</td>
          <td>${escapeHtml(money(Number(lineTotal)))}</td>
        </tr>
      `;
    }).join('');

    const billNumber = sale.bill_number || 'N/A';

    const customerName =
      sale.customer_name ||
      customers.find(c => c.id === sale.customer_id)?.full_name ||
      tr('Walk-in Customer', 'साधारण ग्राहक');

    const totalAmount = Number(sale.total_amount ?? sale.total ?? 0);
    const paidAmountValue = Number(sale.paid_amount ?? sale.paid ?? 0);
    const dueAmount = Number(sale.due_amount ?? sale.due ?? 0);

    const saleDate = sale.sale_date || sale.date || new Date().toISOString();

    const receiptHtml = `
      <!DOCTYPE html>
      <html lang="${ne ? 'ne' : 'en'}">
      <head>
        <meta charset="UTF-8">
        <title>${escapeHtml(receiptText.title)} ${escapeHtml(billNumber)}</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 30px;
            color: #172438;
            max-width: 750px;
            margin: auto;
          }
          h1 {
            text-align: center;
            margin-bottom: 5px;
            font-size: 28px;
          }
          .sub {
            text-align: center;
            color: #666;
            margin-bottom: 25px;
          }
          .details {
            line-height: 1.8;
            font-size: 14px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 25px;
          }
          th, td {
            border-bottom: 1px solid #ddd;
            padding: 12px 7px;
            text-align: left;
            font-size: 13px;
          }
          th {
            background: #f4f2ed;
          }
          .totals {
            margin-top: 25px;
            margin-left: auto;
            width: 280px;
          }
          .totals p {
            display: flex;
            justify-content: space-between;
          }
          .grand {
            border-top: 2px solid #172438;
            padding-top: 10px;
            font-size: 18px;
          }
          .thanks {
            text-align: center;
            margin-top: 45px;
            font-weight: bold;
          }
          @media print {
            body { padding: 10px; }
          }
        </style>
      </head>
      <body>
        <h1>D.R GLOBAL</h1>
        <div class="sub">${escapeHtml(receiptText.title)}</div>

        <div class="details">
          <div><b>${escapeHtml(receiptText.bill)}</b> ${escapeHtml(billNumber)}</div>
          <div><b>${escapeHtml(receiptText.customer)}</b> ${escapeHtml(customerName)}</div>
          <div><b>${escapeHtml(receiptText.date)}</b> ${escapeHtml(new Date(saleDate).toLocaleString(locale))}</div>
        </div>

        <table>
          <thead>
            <tr>
              <th>${escapeHtml(receiptText.product)}</th>
              <th>${escapeHtml(receiptText.qty)}</th>
              <th>${escapeHtml(receiptText.price)}</th>
              <th>${escapeHtml(receiptText.total)}</th>
            </tr>
          </thead>
          <tbody>
            ${rows || `<tr><td colspan="4">${escapeHtml(receiptText.noProducts)}</td></tr>`}
          </tbody>
        </table>

        <div class="totals">
          <p><span>${escapeHtml(receiptText.grandTotal)}</span><b>${escapeHtml(money(totalAmount))}</b></p>
          <p><span>${escapeHtml(receiptText.amountPaid)}</span><b>${escapeHtml(money(paidAmountValue))}</b></p>
          <p class="grand"><span>${escapeHtml(receiptText.balanceDue)}</span><b>${escapeHtml(money(dueAmount))}</b></p>
        </div>

        <div class="thanks">
          ${escapeHtml(receiptText.thanks)}
        </div>
      </body>
      </html>
    `;

    const printFrame = document.createElement('iframe');

    printFrame.style.position = 'fixed';
    printFrame.style.width = '1px';
    printFrame.style.height = '1px';
    printFrame.style.left = '-10000px';
    printFrame.style.top = '0';
    printFrame.style.border = '0';

    document.body.appendChild(printFrame);

    const frameDocument = printFrame.contentDocument;
    const frameWindow = printFrame.contentWindow;

    if (!frameDocument || !frameWindow) {
      printFrame.remove();
      setError(
        tr(
          'Unable to prepare receipt for printing. Please try again.',
          'रसिद प्रिन्टका लागि तयार गर्न सकिएन। फेरि प्रयास गर्नुहोस्।'
        )
      );
      return;
    }

    frameWindow.onafterprint = () => {
      printFrame.remove();
    };

    frameDocument.open();
    frameDocument.write(receiptHtml);
    frameDocument.close();

    window.setTimeout(() => {
      try {
        frameWindow.focus();
        frameWindow.print();
      } catch (error) {
        printFrame.remove();
        setError(
          tr('Printing failed. Please try again.', 'प्रिन्ट गर्न सकिएन। फेरि प्रयास गर्नुहोस्।')
        );
      }
    }, 700);
  }

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>
            {tr('Sales & Billing', 'बिक्री तथा बिलिङ')}
          </h1>
          <div style={styles.muted}>
            {tr(
              'Create bills, receive payments and manage sales.',
              'बिल बनाउनुहोस्, भुक्तानी लिनुहोस् र बिक्री व्यवस्थापन गर्नुहोस्।'
            )}
          </div>
        </div>

        <button style={styles.secondaryButton} onClick={loadData}>
          {tr('Refresh', 'रिफ्रेस गर्नुहोस्')}
        </button>
      </div>

      <div style={{ ...styles.panel, padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', borderColor: isOnline ? '#b8e3c8' : '#e6c27a' }}>
        <div style={{ fontWeight: 800, color: isOnline ? '#247443' : '#946200' }}>{isOnline ? '● ONLINE' : '● OFFLINE'} · {pendingOfflineCount} {tr('sale(s) waiting to sync', 'बिक्री सिंक हुन बाँकी')}</div>
        <div style={{ ...styles.muted, maxWidth: 600 }}>{tr('Offline sales are stored on this device. LOCAL receipt numbers are temporary until server confirmation. Offline stock is provisional across disconnected devices.', 'अफलाइन बिक्री यस उपकरणमा सुरक्षित हुन्छ। सर्भरमा पुष्टि नभएसम्म LOCAL रसिद अस्थायी हुन्छ। छुट्टिएका उपकरणबीच अफलाइन स्टक अस्थायी हुन्छ।')}</div>
      </div>

      <div style={styles.tabs}>
        <button
          style={{ ...styles.tab, ...(tab === 'new' ? styles.activeTab : {}) }}
          onClick={() => { setTab('new'); setSelectedSale(null); }}
        >
          + {tr('New Sale', 'नयाँ बिक्री')}
        </button>

        <button
          style={{ ...styles.tab, ...(tab === 'history' ? styles.activeTab : {}) }}
          onClick={() => { setTab('history'); setSelectedSale(null); }}
        >
          {tr('Sales History', 'बिक्री इतिहास')}
        </button>
      </div>

      {error && <div style={styles.error}>{error}</div>}
      {message && <div style={styles.success}>{message}</div>}

      {loading && (
        <div style={styles.panel}>
          {tr('Loading sales data...', 'बिक्री विवरण लोड हुँदैछ...')}
        </div>
      )}

      {!loading && tab === 'new' && (
        <>
          {lastBill && (
            <div style={styles.panel}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <b>{lastBill.pending_sync ? tr('Sale saved · waiting to sync', 'बिक्री सुरक्षित भयो · सिंक हुन बाँकी') : tr('Last sale completed successfully', 'पछिल्लो बिक्री सफलतापूर्वक पूरा भयो')}</b>
                  <div style={styles.muted}>
                    {tr('Bill:', 'बिल:')} {lastBill.bill_number}
                  </div>
                  <div style={{ marginTop: 8, fontWeight: 800 }}>
                    {money(Number(lastBill.total_amount))}
                  </div>
                </div>


                <button style={styles.goldButton} onClick={() => printReceipt(lastBill)}>
                  {tr('Print Receipt', 'रसिद प्रिन्ट गर्नुहोस्')}
                </button>
              </div>
              {pendingSerialSale && pendingSerialSale.id===lastBill.sale_id && <div style={{marginTop:14,paddingTop:12,borderTop:'1px solid #e5e8ed'}}>
                <b>Bag serials linked to this bill</b>
                <div style={styles.muted}>Registered bag barcodes are assigned automatically during checkout. Scan only any remaining unregistered physical units.</div>
                {pendingSerialSale?.items.some(item=>(serialAssigned[item.product_id]||0)<item.quantity) && <div style={{display:'flex',gap:8,marginTop:10,flexWrap:'wrap'}}>
                  <input autoFocus value={serialScan} onChange={e=>setSerialScan(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void assignScannedSerial();}}} placeholder="Scan remaining serial and press Enter" style={{...styles.input,flex:'1 1 220px'}}/>
                  <button disabled={serialSaving||!serialScan.trim()} style={styles.button} onClick={()=>void assignScannedSerial()}>{serialSaving?'Saving…':'Assign serial'}</button>
                </div>}
                {!pendingSerialSale?.items.some(item=>(serialAssigned[item.product_id]||0)<item.quantity)&&<div style={{fontSize:12,color:'#167c48',marginTop:8}}>All units on this bill have serials assigned.</div>}
                <div style={{display:'grid',gap:5,marginTop:10}}>
                  {pendingSerialSale?.items.map(item=><div key={item.product_id} style={{display:'flex',justifyContent:'space-between',gap:8,fontSize:12}}><span>{item.product_name}</span><b>{serialAssigned[item.product_id]||0} / {item.quantity} scanned</b></div>)}
                </div>
                <button style={{...styles.secondaryButton,marginTop:8}} onClick={()=>setPendingSerialSale(null)}>Finish serial scanning</button>
              </div>}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 18, alignItems: 'start' }}>
            <section style={styles.panel}>
              <h3 style={{ marginTop: 0 }}>
                {tr('Select Products', 'उत्पादन छान्नुहोस्')}
              </h3>

              <input
                style={styles.input}
                placeholder={tr(
                  'Search product name, SKU or barcode...',
                  'उत्पादनको नाम, SKU वा बारकोड खोज्नुहोस्...'
                )}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />

              <div style={{ ...styles.grid, marginTop: 15 }}>
                {filteredProducts.map(product => (
                  <div key={product.id} style={styles.product}>
                    <b>{product.product_name}</b>

                    <span style={styles.muted}>
                      {product.sku || tr('No SKU', 'SKU छैन')} · {product.unit}
                    </span>

                    <b style={{ color: '#A77E32' }}>
                      {money(product.selling_price)}
                    </b>

                    {product.colorVariants?.length ? (
                      <div style={{ display: 'grid', gap: 7 }}>
                        <small style={styles.muted}>Shop stock (warehouse stock is separate until transferred)</small>
                        {product.colorVariants.map(variant => (
                          <button key={variant.id} style={{ ...styles.secondaryButton, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, opacity: variant.stock <= 0 ? .55 : 1 }} onClick={() => addToCart(product, variant)} disabled={variant.stock <= 0}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><i style={{ width: 13, height: 13, borderRadius: '50%', background: variant.color_hex, border: '1px solid #aab3bf' }} />{variant.color_name}</span>
                            <b>{variant.stock} pcs in shop{variant.warehouseStock ? ' · '+variant.warehouseStock+' in warehouse' : ''}</b>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <>
                        <span style={styles.muted}>{product.track_stock ? `${tr('Shop stock:', 'पसल स्टक:')} ${product.stock}${product.warehouseStock ? ' · Warehouse: '+product.warehouseStock : ''}` : tr('Stock not tracked', 'स्टक ट्र्याक गरिएको छैन')}</span>
                        <button style={styles.secondaryButton} onClick={() => addToCart(product)} disabled={product.track_stock && product.stock <= 0}>
                          {product.track_stock && product.stock <= 0 ? tr('Out of stock', 'स्टक सकियो') : tr('Add to bill', 'बिलमा थप्नुहोस्')}
                        </button>
                      </>
                    )}
                  </div>
                ))}

                {filteredProducts.length === 0 && (
                  <div style={styles.muted}>
                    {tr('No matching products found.', 'मिल्ने उत्पादन भेटिएन।')}
                  </div>
                )}
              </div>
            </section>

            <section style={styles.panel}>
              <h3 style={{ marginTop: 0 }}>
                {tr('Current Bill', 'हालको बिल')}
              </h3>

              <div style={styles.tableWrap}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>{tr('Product', 'उत्पादन')}</th>
                      <th style={styles.th}>{tr('Qty', 'परिमाण')}</th>
                      <th style={styles.th}>{tr('Price', 'मूल्य')}</th>
                      <th style={styles.th}>{tr('Total', 'जम्मा')}</th>
                      <th style={styles.th}></th>
                    </tr>
                  </thead>

                  <tbody>
                    {cart.map(item => (
                      <tr key={item.product.id + ':' + (item.colorOptionId || '')}>
                        <td style={styles.td}>
                          <b>{item.product.product_name}{item.colorName ? ' · ' + item.colorName : ''}</b>
                        </td>

                        <td style={styles.td}>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={item.quantity}
                            style={{ ...styles.input, width: 70, padding: 7 }}
                            onChange={e =>
                              changeQuantity(item.product.id + ':' + (item.colorOptionId || ''), Number(e.target.value))
                            }
                          />
                        </td>

                        <td style={styles.td}>
                          {money(item.product.selling_price)}
                        </td>

                        <td style={styles.td}>
                          {money(item.product.selling_price * item.quantity)}
                        </td>

                        <td style={styles.td}>
                          <button
                            style={styles.secondaryButton}
                            onClick={() => changeQuantity(item.product.id + ':' + (item.colorOptionId || ''), 0)}
                          >
                            {tr('Remove', 'हटाउनुहोस्')}
                          </button>
                        </td>
                      </tr>
                    ))}

                    {cart.length === 0 && (
                      <tr>
                        <td style={styles.td} colSpan={5}>
                          {tr('No products added yet.', 'अहिलेसम्म उत्पादन थपिएको छैन।')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div style={{ marginTop: 18 }}>
                <div style={styles.total}>
                  <span>{tr('Subtotal', 'उप-जम्मा')}</span>
                  <b>{money(subtotal)}</b>
                </div>

                <div style={styles.total}>
                  <span>{tr('Tax', 'कर')}</span>
                  <b>{money(taxTotal)}</b>
                </div>

                <div style={{ ...styles.total, borderTop: '1px solid #E5E8ED', paddingTop: 14, fontSize: 19 }}>
                  <b>{tr('Grand Total', 'कुल जम्मा')}</b>
                  <b>{money(total)}</b>
                </div>
              </div>

              <div style={{ marginTop: 20 }}>
                <label style={styles.label}>
                  {tr('Customer', 'ग्राहक')}
                </label>

                <select
                  style={styles.input}
                  value={customerId}
                  onChange={e => setCustomerId(e.target.value)}
                >
                  <option value="">
                    {tr('Walk-in Customer (no credit)', 'साधारण ग्राहक (उधारो छैन)')}
                  </option>

                  {customers.map(customer => (
                    <option key={customer.id} value={customer.id}>
                      {customer.full_name}{customer.phone ? ` - ${customer.phone}` : ''}
                    </option>
                  ))}
                </select>

                <button
                  style={{ ...styles.secondaryButton, marginTop: 9 }}
                  onClick={() => setShowCustomerForm(!showCustomerForm)}
                >
                  + {tr('Add New Customer', 'नयाँ ग्राहक थप्नुहोस्')}
                </button>
              </div>

              {showCustomerForm && (
                <form onSubmit={createCustomer} style={{ display: 'grid', gap: 10, marginTop: 14, padding: 14, background: '#F7F8FA', borderRadius: 10 }}>
                  <b>{tr('New Customer', 'नयाँ ग्राहक')}</b>

                  <input
                    style={styles.input}
                    placeholder={tr('Customer full name', 'ग्राहकको पूरा नाम')}
                    value={newCustomerName}
                    onChange={e => setNewCustomerName(e.target.value)}
                  />

                  <input
                    style={styles.input}
                    placeholder={tr('Phone number', 'फोन नम्बर')}
                    value={newCustomerPhone}
                    onChange={e => setNewCustomerPhone(e.target.value)}
                  />

                  <button style={styles.button} disabled={saving}>
                    {saving
                      ? tr('Saving...', 'सेभ हुँदैछ...')
                      : tr('Save Customer', 'ग्राहक सेभ गर्नुहोस्')}
                  </button>
                </form>
              )}

              <div style={{ display: 'grid', gap: 12, marginTop: 20 }}>
                <div>
                  <label style={styles.label}>
                    {tr('Amount Received', 'प्राप्त रकम')}
                  </label>

                  <input
                    type="number"
                    min="0"
                    max={total}
                    step="0.01"
                    style={styles.input}
                    placeholder={tr('Enter received amount', 'प्राप्त रकम लेख्नुहोस्')}
                    value={paidAmount}
                    onChange={e => setPaidAmount(e.target.value)}
                  />

                  <div style={styles.muted}>
                    {tr(
                      'Enter the amount actually received from the customer.',
                      'ग्राहकबाट वास्तवमै प्राप्त भएको रकम लेख्नुहोस्।'
                    )}
                  </div>
                </div>

                <div>
                  <label style={styles.label}>
                    {tr('Payment Method', 'भुक्तानी विधि')}
                  </label>

                  <select
                    style={styles.input}
                    value={paymentMethod}
                    onChange={e => setPaymentMethod(e.target.value)}
                  >
                    {paymentMethods.map(method => (
                      <option key={method} value={method}>
                        {paymentLabel(method)}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ background: '#F4F2ED', padding: 14, borderRadius: 9 }}>
                  <div style={styles.total}>
                    <span>{tr('Received', 'प्राप्त भयो')}</span>
                    <b>{money(paid)}</b>
                  </div>

                  <div style={styles.total}>
                    <span>{tr('Balance Due', 'तिर्न बाँकी')}</span>
                    <b style={{ color: due > 0 ? '#B34B38' : '#247443' }}>
                      {money(due)}
                    </b>
                  </div>
                </div>

                <button
                  style={styles.goldButton}
                  disabled={saving || cart.length === 0}
                  onClick={completeSale}
                >
                  {saving
                    ? tr('Processing Sale...', 'बिक्री प्रक्रिया हुँदैछ...')
                    : `${tr('Complete Sale', 'बिक्री पूरा गर्नुहोस्')} · ${money(total)}`}
                </button>

                <button
                  style={styles.secondaryButton}
                  onClick={() => {
                    setCart([]);
                    setPaidAmount('');
                    setCustomerId('');
                    setError('');
                  }}
                >
                  {tr('Clear Bill', 'बिल खाली गर्नुहोस्')}
                </button>
              </div>
            </section>
          </div>
        </>
      )}

      {!loading && tab === 'cash-close' && (
        <section style={styles.panel}>
          <h3 style={{marginTop:0}}>{tr('Daily Cash Closing','दैनिक नगद मिलान')}</h3>
          <p style={styles.muted}>{tr('Compare today’s cash sales with the physical cash in the drawer. Bank, card and wallet payments are excluded.','आजको नगद बिक्री र क्यास ड्रअरमा भएको नगद तुलना गर्नुहोस्। बैंक, कार्ड र वालेट समावेश हुँदैन।')}</p>
          {cashCloseLoading?<p style={styles.muted}>{tr('Loading cash figures…','नगद विवरण लोड हुँदैछ…')}</p>:<>
            <div style={styles.grid}>
              <div style={styles.product}><span style={styles.muted}>{tr('Expected cash','अपेक्षित नगद')}</span><strong style={{fontSize:22}}>{money(cashExpected)}</strong></div>
              <div style={styles.product}><span style={styles.muted}>{tr('Counted cash','गनेको नगद')}</span><strong style={{fontSize:22}}>{cashCounted===''?'—':money(Number(cashCounted))}</strong></div>
              <div style={styles.product}><span style={styles.muted}>{tr('Difference','फरक')}</span><strong style={{fontSize:22,color:cashCounted===''?'#64748b':Number(cashCounted)-cashExpected<0?'#dc2626':'#15803d'}}>{cashCounted===''?'—':money(Number(cashCounted)-cashExpected)}</strong></div>
            </div>
            <div style={{display:'grid',gap:12,maxWidth:520,marginTop:18}}>
              <label style={styles.label}>{tr('Cash physically counted','वास्तवमा गनेको नगद')}<input type="number" min="0" step="0.01" value={cashCounted} onChange={e=>setCashCounted(e.target.value)} style={styles.input}/></label>
              <label style={styles.label}>{tr('Notes (optional)','कैफियत (ऐच्छिक)')}<textarea value={cashNotes} onChange={e=>setCashNotes(e.target.value)} rows={3} style={styles.input}/></label>
              {cashClosing&&<p style={styles.muted}>{tr('Last saved','अन्तिम सुरक्षित समय')}: {new Date(cashClosing.created_at).toLocaleString(locale)}</p>}
              <button style={styles.goldButton} disabled={cashCloseSaving} onClick={saveCashClosing}>{cashCloseSaving?tr('Saving…','सुरक्षित हुँदैछ…'):tr('Save Daily Closing','दैनिक मिलान सुरक्षित गर्नुहोस्')}</button>
            </div>
          </>}
        </section>
      )}

      {!loading && tab === 'history' && (
        <section style={styles.panel}>
          <h3 style={{ marginTop: 0 }}>
            {tr('Sales History', 'बिक्री इतिहास')}
          </h3>

          {/* SALES FINANCIAL SUMMARY */}
          <div style={styles.grid}>
            {[
              {
                title: tr('Total Sales', 'कुल बिक्री'),
                value: salesSummary.totalSales,
                color: '#2563EB',
                background: '#EFF6FF',
              },
              {
                title: tr('Total Received', 'कुल प्राप्त रकम'),
                value: salesSummary.totalReceived,
                color: '#15803D',
                background: '#F0FDF4',
              },
              {
                title: tr('Balance Due', 'तिर्न बाँकी'),
                value: salesSummary.totalDue,
                color: '#D97706',
                background: '#FFFBEB',
              },
              {
                title: tr('Total Discount', 'कुल छुट'),
                value: salesSummary.totalDiscount,
                color: '#9333EA',
                background: '#FAF5FF',
              },
              {
                title: tr('Total Profit', 'कुल नाफा'),
                value: salesSummary.totalProfit,
                color: '#047857',
                background: '#ECFDF5',
              },
            ].map(item => (
              <div
                key={item.title}
                style={{
                  padding: 18,
                  borderRadius: 12,
                  background: item.background,
                  border: '1px solid #E5E8ED',
                }}
              >
                <div style={{
                  fontSize: 13,
                  color: '#64748B',
                  fontWeight: 700,
                }}>
                  {item.title}
                </div>

                <div style={{
                  fontSize: 22,
                  fontWeight: 800,
                  color: item.color,
                  marginTop: 9,
                }}>
                  {money(item.value)}
                </div>

                <div style={{
                  fontSize: 11,
                  color: '#718096',
                  marginTop: 5,
                }}>
                  {salesSummary.count} {tr('sales recorded', 'बिक्री रेकर्ड')}
                </div>
              </div>
            ))}
          </div>

          {selectedSale ? (
            <>
              <button
                style={{ ...styles.secondaryButton, marginTop: 18 }}
                onClick={() => setSelectedSale(null)}
              >
                ← {tr('Back to Sales', 'बिक्री सूचीमा फर्कनुहोस्')}
              </button>

              <h3>{selectedSale.bill_number}</h3>

              <p style={styles.muted}>
                {new Date(selectedSale.sale_date).toLocaleString(locale)}
              </p>

              <div style={styles.tableWrap}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>{tr('Product', 'उत्पादन')}</th>
                      <th style={styles.th}>{tr('Quantity', 'परिमाण')}</th>
                      <th style={styles.th}>{tr('Unit Price', 'प्रति एकाइ मूल्य')}</th>
                      <th style={styles.th}>{tr('Line Total', 'लाइन जम्मा')}</th>
                    </tr>
                  </thead>

                  <tbody>
                    {saleItems.map((item: any) => (
                      <tr key={item.id}>
                        <td style={styles.td}>{item.product_name_snapshot}</td>
                        <td style={styles.td}>{item.quantity}</td>
                        <td style={styles.td}>{money(Number(item.unit_price))}</td>
                        <td style={styles.td}>{money(Number(item.line_total))}</td>
                      </tr>
                    ))}

                    {saleItems.length === 0 && (
                      <tr>
                        <td style={styles.td} colSpan={4}>
                          {tr('No product details available.', 'उत्पादन विवरण उपलब्ध छैन।')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div style={{ maxWidth: 360, marginLeft: 'auto', marginTop: 15 }}>
                <div style={styles.total}>
                  <span>{tr('Total', 'जम्मा')}</span>
                  <b>{money(Number(selectedSale.total_amount))}</b>
                </div>

                <div style={styles.total}>
                  <span>{tr('Paid', 'तिरेको')}</span>
                  <b>{money(Number(selectedSale.paid_amount))}</b>
                </div>

                <div style={styles.total}>
                  <span>{tr('Due', 'बाँकी')}</span>
                  <b>{money(Number(selectedSale.due_amount))}</b>
                </div>
              </div>

              <button
                style={{ ...styles.goldButton, marginTop: 15 }}
                onClick={() => printReceipt(selectedSale)}
              >
                {tr('Print This Receipt', 'यो रसिद प्रिन्ट गर्नुहोस्')}
              </button>
            </>
          ) : (
            <div style={{ ...styles.tableWrap, marginTop: 20 }}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>{tr('Bill Number', 'बिल नम्बर')}</th>
                    <th style={styles.th}>{tr('Date', 'मिति')}</th>
                    <th style={styles.th}>{tr('Total', 'जम्मा')}</th>
                    <th style={styles.th}>{tr('Paid', 'तिरेको')}</th>
                    <th style={styles.th}>{tr('Due', 'बाँकी')}</th>
                    <th style={styles.th}>{tr('Status', 'स्थिति')}</th>
                    <th style={styles.th}>{tr('Action', 'कार्य')}</th>
                  </tr>
                </thead>

                <tbody>
                  {sales.map(sale => (
                    <tr key={sale.id}>
                      <td style={styles.td}>
                        <b>{sale.bill_number}</b>
                      </td>

                      <td style={styles.td}>
                        {new Date(sale.sale_date).toLocaleDateString(locale)}
                      </td>

                      <td style={styles.td}>
                        {money(Number(sale.total_amount))}
                      </td>

                      <td style={styles.td}>
                        {money(Number(sale.paid_amount))}
                      </td>

                      <td style={styles.td}>
                        {money(Number(sale.due_amount))}
                      </td>

                      <td style={styles.td}>
                        {statusLabel(sale.status)}
                      </td>

                      <td style={styles.td}>
                        <button
                          style={styles.secondaryButton}
                          onClick={() => openSale(sale)}
                        >
                          {tr('View Bill', 'बिल हेर्नुहोस्')}
                        </button>
                      </td>
                    </tr>
                  ))}

                  {sales.length === 0 && (
                    <tr>
                      <td style={styles.td} colSpan={7}>
                        {tr('No sales recorded yet.', 'अहिलेसम्म कुनै बिक्री रेकर्ड गरिएको छैन।')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
