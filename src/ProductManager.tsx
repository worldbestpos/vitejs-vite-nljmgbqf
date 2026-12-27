
import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from './supabase';
import { useLanguage } from './i18n';

type Props = {
  companyId: string;
  currency: string;
  initialTab: 'Products' | 'Categories';
};

type Category = {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
};

type ProductColorOption = { id?: string; color_name: string; color_hex: string; is_available: boolean; location_type: 'branch' | 'warehouse'; location_id: string; quantity: string };
type StockLocation = { id: string; label: string; type: 'branch' | 'warehouse' };
type ColorStockRow = { color_option_id: string; location_type: 'branch' | 'warehouse'; branch_id: string | null; warehouse_id: string | null; quantity_on_hand: number; low_stock_threshold?: number };

type Product = {
  id: string;
  product_name: string;
  sku: string | null;
  barcode: string | null;
  category_id: string | null;
  purchase_price: number;
  selling_price: number;
  unit: string;
  track_stock: boolean;
  is_active: boolean;
};

const emptyProduct = {
  product_name: '',
  sku: '',
  barcode: '',
  category_id: '',
  purchase_price: '0',
  selling_price: '0',
  unit: 'pcs',
};


type ProductImportRow = {
  product_name: string; sku: string; barcode: string; category: string;
  purchase_price: number; selling_price: number; unit: string; description: string; image_url: string;
  line: number; error?: string;
};

function parseProductCsv(text: string): ProductImportRow[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(v => v !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim()); if (row.some(v => v !== '')) rows.push(row);
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one product.');
  const headers = rows[0].map(h => h.toLowerCase().replace(/[\s-]+/g, '_'));
  const idx = (names: string[]) => headers.findIndex(h => names.includes(h));
  if (idx(['product_name','name','product']) < 0 || idx(['purchase_price','cost_price','purchase','cost']) < 0 || idx(['selling_price','sale_price','selling','price']) < 0) throw new Error('CSV must include product_name, purchase_price and selling_price columns.');
  const get = (r: string[], names: string[]) => { const i = idx(names); return i < 0 ? '' : (r[i] || '').trim(); };
  const result = rows.slice(1).map((r, i): ProductImportRow => {
    const purchase = Number(get(r, ['purchase_price','cost_price','purchase','cost']));
    const selling = Number(get(r, ['selling_price','sale_price','selling','price']));
    const name = get(r, ['product_name','name','product']);
    const imageUrl = get(r,['image_url','image']);
    const validImageUrl = !imageUrl || /^https:\/\//i.test(imageUrl);
    const issue = !name ? 'Product name is required.' :
      !Number.isFinite(purchase) || purchase < 0 ? 'Purchase price must be zero or more.' :
      !Number.isFinite(selling) || selling < 0 ? 'Selling price must be zero or more.' :
      !validImageUrl ? 'Image URL must start with https://.' : '';
    return { product_name:name, sku:get(r,['sku','product_code']), barcode:get(r,['barcode','bar_code']),
      category:get(r,['category','category_name']), purchase_price:purchase, selling_price:selling,
      unit:get(r,['unit']) || 'pcs', description:get(r,['description','notes']), image_url:imageUrl, line:i+2, error:issue || undefined };
  });
  const seen = new Set<string>();
  for (const item of result) {
    const keys = [item.sku,item.barcode].filter(Boolean).map(v => v.toLowerCase());
    if (!item.error && keys.some(key => seen.has(key))) item.error = 'Duplicate SKU/barcode in this file.';
    keys.forEach(key => seen.add(key));
  }
  return result;
}

export default function ProductManager({
  companyId,
  currency,
  initialTab,
}: Props) {
  const { language } = useLanguage();
  const ne = language === 'ne';

  const tr = (english: string, nepali: string) =>
    ne ? nepali : english;

  const [tab, setTab] = useState(initialTab);
  const [products, setProducts] = useState<Product[]>([]);
  const [productColors, setProductColors] = useState<(ProductColorOption & { product_id: string })[]>([]);
  const [colorOptions, setColorOptions] = useState<ProductColorOption[]>([]);
  const [stockLocations, setStockLocations] = useState<StockLocation[]>([]);
  const [colorStockRows, setColorStockRows] = useState<ColorStockRow[]>([]);
  const [savingColorIndex, setSavingColorIndex] = useState<number | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [productForm, setProductForm] = useState(emptyProduct);
  const [categoryName, setCategoryName] = useState('');
  const [categoryDescription, setCategoryDescription] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [importRows, setImportRows] = useState<ProductImportRow[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importSummary, setImportSummary] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    loadData();
  }, [companyId]);

  async function loadData() {
    setError('');

    const [p, c, colors, branches, warehouses, colorStock] = await Promise.all([
      supabase
        .from('products')
        .select('*')
        .eq('company_id', companyId)
        .eq('is_active', true)
        .order('created_at', { ascending: false }),
      supabase
        .from('product_categories')
        .select('*')
        .eq('company_id', companyId)
        .order('name'),
      supabase.from('product_color_options').select('*').eq('company_id', companyId),
      supabase.from('branches').select('id,branch_name').eq('company_id', companyId).eq('is_active', true).order('branch_name'),
      supabase.from('warehouses').select('id,warehouse_name').eq('company_id', companyId).eq('is_active', true).order('warehouse_name'),
      supabase.from('product_color_inventory').select('*').eq('company_id', companyId),
    ]);

    if (p.error) setError(p.error.message);
    else setProducts((p.data || []) as Product[]);

    if (c.error) setError(c.error.message);
    else setCategories((c.data || []) as Category[]);
    if (colors.error) setError(colors.error.message);
    else setProductColors((colors.data || []) as (ProductColorOption & { product_id: string })[]);
    setStockLocations([...(branches.data || []).map((b: any) => ({ id: b.id, label: b.branch_name, type: 'branch' as const })), ...(warehouses.data || []).map((w: any) => ({ id: w.id, label: w.warehouse_name, type: 'warehouse' as const }))]);
    if (colorStock.error) setError(colorStock.error.message);
    else setColorStockRows((colorStock.data || []) as ColorStockRow[]);
  }

  function startNewProduct() {
    setEditingId(null);
    setProductForm(emptyProduct);
    setColorOptions([]);
    setShowForm(true);
    setMessage('');
    setError('');
  }

  function editProduct(p: Product) {
    setEditingId(p.id);
    setColorOptions(productColors.filter((color) => color.product_id === p.id).map((color) => { const stock = colorStockRows.find((s) => s.color_option_id === color.id); const loc = stock ? stockLocations.find((l) => l.id === (stock.location_type === 'branch' ? stock.branch_id : stock.warehouse_id)) : undefined; return { color_name: color.color_name, color_hex: color.color_hex, is_available: color.is_available, location_type: stock?.location_type || 'warehouse', location_id: loc?.id || '', quantity: stock ? String(stock.quantity_on_hand) : '0', id: color.id }; }));
    setProductForm({
      product_name: p.product_name,
      sku: p.sku || '',
      barcode: p.barcode || '',
      category_id: p.category_id || '',
      purchase_price: String(p.purchase_price),
      selling_price: String(p.selling_price),
      unit: p.unit || 'pcs',
    });
    setShowForm(true);
    setMessage('');
    setError('');
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');

    const payload = {
      company_id: companyId,
      product_name: productForm.product_name.trim(),
      sku: productForm.sku.trim() || null,
      barcode: productForm.barcode.trim() || null,
      category_id: productForm.category_id || null,
      purchase_price: Number(productForm.purchase_price),
      selling_price: Number(productForm.selling_price),
      unit: productForm.unit.trim() || 'pcs',
    };

    if (!payload.product_name || payload.purchase_price < 0 || payload.selling_price < 0 ||
      !Number.isFinite(payload.purchase_price) || !Number.isFinite(payload.selling_price)) {
      setError(tr('Enter a product name and valid prices.', 'कृपया सामानको नाम र सही मूल्य प्रविष्ट गर्नुहोस्।'));
      setBusy(false);
      return;
    }

    const validColors = colorOptions.filter((color) => color.color_name.trim());
    const normalizedColors = validColors.map((color) => color.color_name.trim().toLocaleLowerCase());
    if (new Set(normalizedColors).size !== normalizedColors.length) {
      setError('Each colour name must be unique within this product. Remove duplicate colour rows.');
      setBusy(false);
      return;
    }

    try {
      let savedProductId = editingId;
      let reusedExisting = false;

      // A deleted/inactive legacy row must not reserve an identifier forever.
      // Permanently remove an unused legacy row before creating the new product.
      if (!savedProductId && (payload.sku || payload.barcode)) {
        const { error: cleanupError } = await supabase.rpc('pos_owner_cleanup_inactive_product_identifier', {
          p_company_id: companyId,
          p_sku: payload.sku,
          p_barcode: payload.barcode,
        });
        if (cleanupError) throw new Error(cleanupError.message);
      }

      // Only active products can conflict with a new product. Names are not unique identifiers.
      if (!savedProductId && payload.sku) {
        const { data: skuMatches, error: skuLookupError } = await supabase
          .from('products')
          .select('id,product_name,sku')
          .eq('company_id', companyId)
          .eq('is_active', true)
          .ilike('sku', payload.sku)
          .limit(2);
        if (skuLookupError) throw skuLookupError;
        const skuMatch = skuMatches?.[0];
        if (skuMatch) {
          if (skuMatch.product_name.trim().toLocaleLowerCase() !== payload.product_name.toLocaleLowerCase()) {
            throw new Error('SKU "' + payload.sku + '" is already used by an active product. Choose another SKU or edit that active product.');
          }
          savedProductId = skuMatch.id;
          reusedExisting = true;
        }
      }

      let result: any;
      if (savedProductId) {
        result = await supabase.from('products').update(payload).eq('id', savedProductId).eq('company_id', companyId);
      } else {
        result = await supabase.from('products').insert(payload).select('id').single();
      }
      if (result.error) {
        if (result.error.code === '23505') {
          throw new Error('Cannot save because this SKU or barcode is already used by an active product.');
        }
        throw result.error;
      }
      savedProductId = savedProductId || result.data?.id;
      if (!savedProductId) throw new Error('Product save could not be confirmed. Please reload the product list before trying again.');

      let savedColorRows: { id: string; color_name: string }[] = [];
      if (validColors.length) {
        for (const color of validColors) {
          const colorPayload = {
            company_id: companyId,
            product_id: savedProductId,
            color_name: color.color_name.trim(),
            color_hex: color.color_hex || inferColorHex(color.color_name),
            is_available: color.is_available,
          };
          const colorSave = color.id
            ? await supabase.from('product_color_options').update(colorPayload).eq('id', color.id).eq('product_id', savedProductId).select('id,color_name').single()
            : await supabase.from('product_color_options').upsert(colorPayload, { onConflict: 'product_id,color_name' }).select('id,color_name').single();
          if (colorSave.error) throw new Error('Product saved, but colour "' + color.color_name + '" could not be saved: ' + colorSave.error.message);
          if (colorSave.data) savedColorRows.push(colorSave.data as { id: string; color_name: string });
        }
      }

      // Attach returned database IDs directly to the editor rows. Stock saving no longer
      // depends on React state being refreshed by loadData first.
      const hydratedColors = validColors.map((color) => ({
        ...color,
        id: color.id || savedColorRows.find((saved) =>
          saved.color_name.toLocaleLowerCase() === color.color_name.trim().toLocaleLowerCase()
        )?.id,
      }));
      if (hydratedColors.some((color) => !color.id)) {
        throw new Error('Product and colours were saved, but one colour ID could not be loaded. Please reopen this product and try saving its stock again.');
      }

      setEditingId(savedProductId);
      setColorOptions(hydratedColors);
      setMessage((reusedExisting ? 'Existing product found and updated. ' : 'Product saved. ') +
        'All colours are registered. You can now save stock for each colour.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to save product. Please check the details and try again.');
    } finally {
      setBusy(false);
    }
  }

  function inferColorHex(name: string) {
    const value = name.trim().toLowerCase();
    const colors: Record<string,string> = { black:'#000000', white:'#ffffff', red:'#ef4444', blue:'#2563eb', navy:'#172554', green:'#16a34a', olive:'#808000', yellow:'#facc15', orange:'#f97316', pink:'#ec4899', purple:'#9333ea', violet:'#8b5cf6', brown:'#8b4513', beige:'#f5f5dc', cream:'#fffdd0', grey:'#808080', gray:'#808080', silver:'#c0c0c0', gold:'#d4af37', maroon:'#800000', tan:'#d2b48c', khaki:'#c3b091', burgundy:'#800020', teal:'#0f766e', turquoise:'#40e0d0', cyan:'#06b6d4', magenta:'#d946ef', peach:'#ffcba4', lavender:'#e6e6fa' };
    const exact = colors[value];
    if (exact) return exact;
    const match = Object.keys(colors).find((key) => value.includes(key));
    return match ? colors[match] : '#64748b';
  }

  async function saveColorStock(index: number) {
    const color = colorOptions[index];
    if (!editingId) { setError('Save the product first, then save stock for each colour.'); return; }
    if (!color.color_name.trim()) { setError('Enter the colour name first.'); return; }
    if (!color.location_id) { setError('Choose the shop or warehouse for this colour stock.'); return; }
    const quantity = Number(color.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) { setError('Enter a valid stock quantity (zero or more).'); return; }
    const optionId = color.id || productColors.find((p) => p.product_id === editingId && p.color_name.toLowerCase() === color.color_name.trim().toLowerCase())?.id;
    if (!optionId) { setError('This colour has not been saved yet. Click Save Product first, then try Save stock again.'); return; }
    const location = stockLocations.find((l) => l.id === color.location_id);
    if (!location) { setError('Selected stock location is no longer available.'); return; }
    setSavingColorIndex(index); setError(''); setMessage('');
    const { error } = await supabase.rpc('pos_set_product_color_stock', {
      p_company_id: companyId, p_product_id: editingId, p_color_option_id: optionId,
      p_location_type: location.type, p_branch_id: location.type === 'branch' ? location.id : null,
      p_warehouse_id: location.type === 'warehouse' ? location.id : null, p_quantity: quantity,
    });
    setSavingColorIndex(null);
    if (error) { setError(error.message); return; }
    setMessage(color.color_name + ' stock saved at ' + location.label + '.');
    await loadData();
  }

  async function toggleProduct(p: Product) {
    if (!window.confirm('Permanently delete "' + p.product_name + '"? This cannot be undone. Products with sales, purchase, barcode, receipt or stock history will be protected and cannot be deleted.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    const { data, error } = await supabase.rpc('pos_owner_permanently_delete_product', {
      p_company_id: companyId,
      p_product_id: p.id,
    });
    setBusy(false);
    if (error) {
      setError('Product was not deleted: ' + error.message);
      return;
    }
    setMessage('Product permanently deleted: ' + (data?.product_name || p.product_name));
    if (editingId === p.id) {
      setEditingId(null);
      setShowForm(false);
    }
    await loadData();
  }


  async function readImportFile(file?: File) {
    setError(''); setMessage(''); setImportSummary('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) { setError('Please choose a CSV file.'); return; }
    try {
      const rows = parseProductCsv(await file.text());
      setImportRows(rows); setImportFileName(file.name);
      setImportSummary(rows.length + ' rows loaded. Check the preview before importing.');
    } catch (err) { setImportRows([]); setError(err instanceof Error ? err.message : 'Could not read this CSV.'); }
  }

  async function importProducts() {
    const valid = importRows.filter(r => !r.error);
    if (!valid.length) { setError('There are no valid products to import.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const skuKeys = valid.map(r => r.sku).filter(Boolean);
      const barcodeKeys = valid.map(r => r.barcode).filter(Boolean);
      // Clear unused legacy deleted rows first, so their identifiers are available again.
      for (const row of valid) {
        if (!row.sku && !row.barcode) continue;
        const { error: cleanupError } = await supabase.rpc('pos_owner_cleanup_inactive_product_identifier', {
          p_company_id: companyId,
          p_sku: row.sku || null,
          p_barcode: row.barcode || null,
        });
        if (cleanupError) throw cleanupError;
      }
      let existing: any[] = [];
      if (skuKeys.length || barcodeKeys.length) {
        const [bySku, byBarcode] = await Promise.all([
          skuKeys.length ? supabase.from('products').select('sku,barcode').eq('company_id', companyId).eq('is_active', true).in('sku', skuKeys) : Promise.resolve({data:[],error:null}),
          barcodeKeys.length ? supabase.from('products').select('sku,barcode').eq('company_id', companyId).eq('is_active', true).in('barcode', barcodeKeys) : Promise.resolve({data:[],error:null}),
        ]);
        if (bySku.error) throw bySku.error;
        if (byBarcode.error) throw byBarcode.error;
        existing = [...(bySku.data || []), ...(byBarcode.data || [])];
      }
      const used = new Set(existing.flatMap(p => [p.sku,p.barcode]).filter(Boolean).map(v => String(v).toLowerCase()));
      const categoriesByName = new Map(categories.map(cat => [cat.name.toLowerCase(),cat.id]));
      const insertRows = valid.filter(r => {
        const keys = [r.sku,r.barcode].filter(Boolean).map(v => v.toLowerCase());
        if (keys.some(k => used.has(k))) return false;
        keys.forEach(k => used.add(k)); return true;
      }).map(r => ({
        company_id:companyId, product_name:r.product_name, sku:r.sku || null, barcode:r.barcode || null,
        category_id:r.category ? categoriesByName.get(r.category.toLowerCase()) || null : null,
        description:r.description || null, image_url:r.image_url || null, purchase_price:r.purchase_price, selling_price:r.selling_price,
        unit:r.unit || 'pcs', track_stock:true, is_active:true,
      }));
      if (insertRows.length) {
        const { error: insertError } = await supabase.from('products').insert(insertRows);
        if (insertError) throw insertError;
      }
      const skipped = valid.length - insertRows.length;
      setMessage('Imported ' + insertRows.length + ' products. Skipped ' + skipped + ' existing duplicate(s) and ' + (importRows.length-valid.length) + ' invalid row(s). Missing category names were left uncategorized.');
      setImportRows([]); setImportFileName(''); setImportSummary('');
      await loadData();
    } catch (err) { setError(err instanceof Error ? err.message : 'Import failed.'); }
    finally { setBusy(false); }
  }

  function downloadProductTemplate() {
    const csv = 'product_name,sku,barcode,category,purchase_price,selling_price,unit,description,image_url\nClassic Tote Bag,LB-TOTE-001,890000000001,Handbags,450,850,pcs,Black everyday tote,https://example.com/bag.jpg\n';
    const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8;'}));
    const link = document.createElement('a'); link.href=url; link.download='ladybug-product-import-template.csv'; link.click(); URL.revokeObjectURL(url);
  }

  async function saveCategory(e: FormEvent) {
    e.preventDefault();
    if (!categoryName.trim()) return;

    setBusy(true);
    setError('');
    setMessage('');

    const { error } = await supabase.from('product_categories').insert({
      company_id: companyId,
      name: categoryName.trim(),
      description: categoryDescription.trim() || null,
    });

    setBusy(false);

    if (error) {
      setError(error.message);
      return;
    }

    setCategoryName('');
    setCategoryDescription('');
    setMessage(
      tr(
        'Category added successfully.',
        'श्रेणी सफलतापूर्वक थपियो।'
      )
    );
    await loadData();
  }

  async function editCategory(c: Category) {
    const name = window.prompt(
      tr('Category name:', 'श्रेणीको नाम:'),
      c.name
    );

    if (name === null || !name.trim()) return;

    const description = window.prompt(
      tr('Category description:', 'श्रेणीको विवरण:'),
      c.description || ''
    );

    if (description === null) return;

    const { error } = await supabase
      .from('product_categories')
      .update({
        name: name.trim(),
        description: description.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', c.id)
      .eq('company_id', companyId);

    if (error) {
      setError(error.message);
    } else {
      setMessage(
        tr('Category updated.', 'श्रेणी अपडेट भयो।')
      );
      await loadData();
    }
  }

  async function deleteCategory(c: Category) {
    if (!window.confirm('Permanently delete category "' + c.name + '"? Products will be kept and changed to Uncategorized.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    // Keep every product, but remove its optional category reference first.
    // The database FK is ON DELETE RESTRICT, so deleting the category alone fails.
    const { error: detachError } = await supabase
      .from('products')
      .update({ category_id: null })
      .eq('company_id', companyId)
      .eq('category_id', c.id);
    if (detachError) {
      setBusy(false);
      setError('Could not detach products from this category: ' + detachError.message);
      return;
    }
    const { error } = await supabase
      .from('product_categories')
      .delete()
      .eq('id', c.id)
      .eq('company_id', companyId);
    setBusy(false);
    if (error) {
      setError('Products were kept, but the category could not be deleted: ' + error.message);
      return;
    }
    setMessage(tr('Category permanently deleted.', 'श्रेणी स्थायी रूपमा हटाइयो।'));
    await loadData();
  }

  const filteredProducts = products.filter((p) => {
    const q = search.toLowerCase();
    return (
      p.product_name.toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.barcode || '').toLowerCase().includes(q)
    );
  });

  const money = (value: number) =>
    `${currency} ${Number(value).toLocaleString('en-IN', {
      maximumFractionDigits: 2,
    })}`;

  const field = {
    width: '100%',
    padding: '11px 12px',
    border: '1px solid #dce2ea',
    borderRadius: 8,
    boxSizing: 'border-box' as const,
    background: 'white',
    color: '#182235',
  };

  const button = {
    padding: '10px 16px',
    border: 0,
    borderRadius: 8,
    cursor: 'pointer',
    fontWeight: 600,
  };

  const unitLabels: Record<string, string> = {
    pcs: tr('Pieces', 'थान'),
    pair: tr('Pair', 'जोडी'),
    set: tr('Set', 'सेट'),
    box: tr('Box', 'बाकस'),
    bottle: tr('Bottle', 'बोतल'),
    pack: tr('Pack', 'प्याकेट'),
    kg: tr('Kilogram', 'किलोग्राम'),
    gram: tr('Gram', 'ग्राम'),
    dozen: tr('Dozen', 'दर्जन'),
  };

  return (
    <div style={{ color: '#182235' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 22,
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>
            {tr('Product Management', 'सामान व्यवस्थापन')}
          </h2>
          <p style={{ color: '#7b8798', fontSize: 13 }}>
            {tr(
              'Manage your products and categories',
              'आफ्ना सामान र श्रेणीहरू व्यवस्थापन गर्नुहोस्'
            )}
          </p>
        </div>

        {tab === 'Products' && <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button type="button" style={{...button,background:'#e9f5ee',color:'#17643c'}} onClick={downloadProductTemplate}>Download CSV template</button>
          <label style={{...button,background:'#17643c',color:'white',display:'inline-flex',alignItems:'center',cursor:'pointer'}}>
            Import products CSV
            <input type="file" accept=".csv,text/csv" style={{display:'none'}} onChange={e=>void readImportFile(e.target.files?.[0])}/>
          </label>
        </div>}
        <button
          style={{ ...button, background: '#182235', color: 'white' }}
          onClick={() => {
            if (tab === 'Products') {
              startNewProduct();
            } else {
              setCategoryName('');
              setCategoryDescription('');
              document.getElementById('category-name')?.focus();
            }
          }}
        >
          +{' '}
          {tab === 'Products'
            ? tr('Add Product', 'सामान थप्नुहोस्')
            : tr('New Category', 'नयाँ श्रेणी')}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {(['Products', 'Categories'] as const).map((t) => (
          <button
            key={t}
            onClick={() => {
              setTab(t);
              setShowForm(false);
              setError('');
              setMessage('');
            }}
            style={{
              ...button,
              background: tab === t ? '#d4a64a' : 'white',
              color: '#182235',
              border: '1px solid #e1e5eb',
            }}
          >
            {t === 'Products'
              ? tr('Products', 'सामानहरू')
              : tr('Categories', 'श्रेणीहरू')}{' '}
            ({t === 'Products' ? products.length : categories.length})
          </button>
        ))}
      </div>

      {message && (
        <p
          style={{
            background: '#eaf7ee',
            color: '#267342',
            padding: 12,
            borderRadius: 8,
          }}
        >
          {message}
        </p>
      )}

      {error && (
        <p
          style={{
            background: '#fff0f0',
            color: '#c62828',
            padding: 12,
            borderRadius: 8,
          }}
        >
          {error}
        </p>
      )}

      {tab === 'Products' && importRows.length > 0 && (
        <section style={{background:'#07150f',color:'#e8f5ed',border:'1px solid #1d6945',borderRadius:12,padding:16,marginBottom:18}}>
          <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap',alignItems:'center'}}>
            <div><strong>Import preview: {importFileName}</strong><div style={{fontSize:12,color:'#a8c6b4',marginTop:4}}>{importSummary}</div></div>
            <div style={{display:'flex',gap:8}}><button type="button" disabled={busy} style={{...button,background:'#1d9a5a',color:'white'}} onClick={()=>void importProducts()}>{busy?'Importing…':'Import valid rows'}</button><button type="button" style={{...button,background:'#20382b',color:'white'}} onClick={()=>{setImportRows([]);setImportFileName('');setImportSummary('');}}>Cancel</button></div>
          </div>
          <div style={{overflowX:'auto',marginTop:12}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:650,fontSize:12}}><thead><tr>{['Line','Product','SKU / Barcode','Purchase','Selling','Status'].map(h=><th key={h} style={{padding:8,textAlign:'left',borderBottom:'1px solid #315441'}}>{h}</th>)}</tr></thead><tbody>{importRows.slice(0,30).map(r=><tr key={r.line}><td style={{padding:8}}>{r.line}</td><td style={{padding:8}}>{r.product_name||'—'}</td><td style={{padding:8}}>{r.sku||r.barcode||'—'}</td><td style={{padding:8}}>{Number.isFinite(r.purchase_price)?money(r.purchase_price):'—'}</td><td style={{padding:8}}>{Number.isFinite(r.selling_price)?money(r.selling_price):'—'}</td><td style={{padding:8,color:r.error?'#ff9a9a':'#a6efc0'}}>{r.error||'Ready'}</td></tr>)}</tbody></table></div>
          {importRows.length>30&&<p style={{fontSize:12,color:'#a8c6b4'}}>Showing first 30 of {importRows.length} rows. All valid rows will be checked on import.</p>}
        </section>
      )}
      {tab === 'Products' && (
        <>
          {showForm && (
            <form
              onSubmit={saveProduct}
              style={{
                background: 'white',
                padding: 22,
                borderRadius: 12,
                marginBottom: 20,
                border: '1px solid #e5e9f0',
              }}
            >
              <h3>
                {editingId
                  ? tr('Edit Product', 'सामान सम्पादन गर्नुहोस्')
                  : tr('Add New Product', 'नयाँ सामान थप्नुहोस्')}
              </h3>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))',
                  gap: 14,
                }}
              >
                <label>
                  {tr('Product Name', 'सामानको नाम')} *
                  <input
                    required
                    style={field}
                    value={productForm.product_name}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        product_name: e.target.value,
                      })
                    }
                  />
                </label>

                <label>
                  SKU
                  <input
                    style={field}
                    value={productForm.sku}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        sku: e.target.value,
                      })
                    }
                  />
                </label>

                <label>
                  {tr('Barcode', 'बारकोड')}
                  <input
                    style={field}
                    value={productForm.barcode}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        barcode: e.target.value,
                      })
                    }
                  />
                </label>

                <label>
                  {tr('Category', 'श्रेणी')}
                  <select
                    style={field}
                    value={productForm.category_id}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        category_id: e.target.value,
                      })
                    }
                  >
                    <option value="">
                      {tr('Uncategorized', 'श्रेणी चयन गरिएको छैन')}
                    </option>
                    {categories
                      .filter((c) => c.is_active)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  {tr('Purchase Price', 'खरिद मूल्य')} *
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    style={field}
                    value={productForm.purchase_price}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        purchase_price: e.target.value,
                      })
                    }
                  />
                </label>

                <label>
                  {tr('Selling Price', 'बिक्री मूल्य')} *
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    style={field}
                    value={productForm.selling_price}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        selling_price: e.target.value,
                      })
                    }
                  />
                </label>

                <label>
                  {tr('Unit', 'एकाइ')}
                  <select
                    style={field}
                    value={productForm.unit}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        unit: e.target.value,
                      })
                    }
                  >
                    {[
                      'pcs',
                      'pair',
                      'set',
                      'box',
                      'bottle',
                      'pack',
                      'kg',
                      'gram',
                      'dozen',
                    ].map((u) => (
                      <option key={u} value={u}>
                        {unitLabels[u]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <section style={{ marginTop: 18, padding: 16, border: '1px solid #dce8df', borderRadius: 10, background: '#f7fbf8' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div><strong>Product colours & location stock</strong><div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>Type a colour name to detect its swatch, choose where it is stored, enter quantity and save that colour.</div></div>
                  <button type="button" style={{ ...button, background: '#17643c', color: 'white' }} onClick={() => setColorOptions([...colorOptions, { color_name: '', color_hex: '#64748b', is_available: true, location_type: 'warehouse', location_id: stockLocations.find((l) => l.type === 'warehouse')?.id || '', quantity: '0' }])}>+ Add colour</button>
                </div>
                {colorOptions.length === 0 && <p style={{ color: '#718096', fontSize: 13, marginBottom: 0 }}>No colours added yet. Add colours such as Black, Brown, Beige or Red.</p>}
                <div style={{ display: 'grid', gap: 9, marginTop: 12 }}>
                  {colorOptions.map((color, index) => {
                    const detected = inferColorHex(color.color_name);
                    const selectedLocation = stockLocations.find((l) => l.id === color.location_id);
                    const currentOption = productColors.find((p) => p.product_id === editingId && p.color_name.toLowerCase() === color.color_name.trim().toLowerCase());
                    const currentQty = currentOption ? colorStockRows.find((s) => s.color_option_id === currentOption.id && s.location_type === selectedLocation?.type && (selectedLocation?.type === 'branch' ? s.branch_id === selectedLocation.id : s.warehouse_id === selectedLocation.id))?.quantity_on_hand ?? 0 : 0;
                    return <div key={index} style={{ display: 'grid', gridTemplateColumns: 'minmax(130px,1.2fr) 48px minmax(180px,1fr) minmax(100px,.6fr) auto auto', alignItems: 'center', gap: 9, background: 'white', padding: 10, border: '1px solid #e2e8f0', borderRadius: 9 }}>
                      <div><input aria-label="Colour name" placeholder="Colour name (e.g. Black)" value={color.color_name} style={field} onChange={(e) => setColorOptions(colorOptions.map((item, i) => i === index ? { ...item, color_name: e.target.value, color_hex: inferColorHex(e.target.value) } : item))} /><small style={{ color: '#64748b' }}>Auto detected colour</small></div>
                      <span title={color.color_name || 'Colour preview'} style={{ width: 38, height: 38, borderRadius: 9, background: color.color_name.trim() ? detected : color.color_hex, border: '1px solid #cbd5e1', display: 'inline-block' }} />
                      <select aria-label="Stock location" value={color.location_id} style={field} onChange={(e) => setColorOptions(colorOptions.map((item, i) => i === index ? { ...item, location_id: e.target.value, location_type: stockLocations.find((l) => l.id === e.target.value)?.type || 'warehouse' } : item))}><option value="">Choose shop / warehouse</option>{stockLocations.map((loc) => <option key={loc.id} value={loc.id}>{loc.type === 'branch' ? 'Shop' : 'Warehouse'} — {loc.label}</option>)}</select>
                      <input aria-label="Colour stock quantity" type="number" min="0" step="1" placeholder="Quantity" value={color.quantity} style={field} onChange={(e) => setColorOptions(colorOptions.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} />
                      <button type="button" disabled={savingColorIndex === index} style={{ ...button, padding: '9px 12px', background: savingColorIndex === index ? '#cbd5e1' : '#17643c', color: 'white', whiteSpace: 'nowrap', cursor: savingColorIndex === index ? 'wait' : 'pointer' }} onClick={() => void saveColorStock(index)}>{savingColorIndex === index ? 'Saving…' : 'Save stock'}</button>
                      <button type="button" aria-label="Remove colour" title="Remove colour" style={{ ...button, padding: 8, background: '#fff1f0', color: '#b42318' }} onClick={() => setColorOptions(colorOptions.filter((_, i) => i !== index))}>×</button>
                      <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#64748b' }}>Current saved stock at selected location: <strong>{currentQty}</strong> pieces. Save the product first to create its colour record; then use Save stock to record the quantity at this location.</div>
                    </div>;
                  })}
                </div>
              </section>

              <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                <button
                  disabled={busy}
                  style={{ ...button, background: '#d4a64a' }}
                >
                  {busy
                    ? tr('Saving...', 'सेभ हुँदैछ...')
                    : tr('Save Product', 'सामान सेभ गर्नुहोस्')}
                </button>

                <button
                  type="button"
                  style={{ ...button, background: '#edf0f4' }}
                  onClick={() => setShowForm(false)}
                >
                  {tr('Cancel', 'रद्द गर्नुहोस्')}
                </button>
              </div>
            </form>
          )}

          <input
            placeholder={tr(
              'Search by product name, SKU or barcode...',
              'सामानको नाम, SKU वा बारकोडबाट खोज्नुहोस्...'
            )}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...field, marginBottom: 16 }}
          />

          <div
            style={{
              background: 'white',
              borderRadius: 12,
              overflowX: 'auto',
            }}
          >
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                minWidth: 750,
              }}
            >
              <thead>
                <tr style={{ background: '#f5f6f9', textAlign: 'left' }}>
                  {[
                    tr('Product', 'सामान'),
                    tr('SKU / Barcode', 'SKU / बारकोड'),
                    tr('Purchase', 'खरिद'),
                    tr('Selling', 'बिक्री'),
                    tr('Status', 'अवस्था'),
                    tr('Actions', 'कार्यहरू'),
                  ].map((h) => (
                    <th key={h} style={{ padding: 14, fontSize: 12 }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {filteredProducts.map((p) => (
                  <tr
                    key={p.id}
                    style={{ borderTop: '1px solid #edf0f4' }}
                  >
                    <td style={{ padding: 14 }}>
                      <strong>{p.product_name}</strong>
                      <div style={{ color: '#8a94a4', fontSize: 12 }}>
                        {categories.find((c) => c.id === p.category_id)
                          ?.name || tr('Uncategorized', 'श्रेणी छैन')}
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 7 }}>
                        {productColors.filter((color) => color.product_id === p.id).map((color) => { const stocks = colorStockRows.filter((s) => s.color_option_id === color.id); const totalQty = stocks.reduce((sum, s) => sum + Number(s.quantity_on_hand || 0), 0); return <span key={color.id || color.color_name} title={stocks.map((s) => { const loc = stockLocations.find((l) => l.id === (s.location_type === 'branch' ? s.branch_id : s.warehouse_id)); return (loc?.label || 'Location') + ': ' + s.quantity_on_hand; }).join(' · ') || 'No stock entered'} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 20, border: '1px solid #e2e8f0', background: totalQty <= 5 ? '#fff1f0' : '#effaf3', color: totalQty <= 5 ? '#b42318' : '#17643c', fontSize: 11 }}><span style={{ width: 11, height: 11, borderRadius: '50%', background: color.color_hex, border: '1px solid #cbd5e1' }} />{color.color_name} · {totalQty} pcs{totalQty <= 5 ? ' · LOW' : ''}</span>; })}
                      </div>
                    </td>

                    <td style={{ padding: 14, fontSize: 12 }}>
                      {p.sku || '—'}
                      <br />
                      {p.barcode || ''}
                    </td>

                    <td style={{ padding: 14 }}>
                      {money(Number(p.purchase_price))}
                    </td>

                    <td style={{ padding: 14 }}>
                      {money(Number(p.selling_price))}
                    </td>

                    <td style={{ padding: 14 }}>
                      <span
                        style={{
                          color: p.is_active ? '#267342' : '#a15b28',
                        }}
                      >
                        {p.is_active ? tr('Active', 'सक्रिय') : tr('Inactive', 'निष्क्रिय')}
                      </span>
                    </td>

                    <td style={{ padding: 14, whiteSpace: 'nowrap' }}>
                      <button
                        style={{
                          ...button,
                          background: '#edf1f7',
                          marginRight: 6,
                        }}
                        onClick={() => editProduct(p)}
                      >
                        {tr('Edit', 'सम्पादन')}
                      </button>

                      <button
                        style={{
                          ...button,
                          background: '#fff1e8',
                          color: '#9a4d20',
                        }}
                        onClick={() => toggleProduct(p)}
                      >
                        {tr('Delete', 'हटाउनुहोस्')}
                      </button>
                    </td>
                  </tr>
                ))}

                {filteredProducts.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        padding: 35,
                        textAlign: 'center',
                        color: '#8792a2',
                      }}
                    >
                      {tr(
                        'No products found. Add your first product.',
                        'कुनै सामान भेटिएन। आफ्नो पहिलो सामान थप्नुहोस्।'
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'Categories' && (
        <>
          <form
            onSubmit={saveCategory}
            style={{
              background: 'white',
              padding: 20,
              borderRadius: 12,
              marginBottom: 20,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))',
              gap: 12,
            }}
          >
            <input
              id="category-name"
              required
              placeholder={tr('Category name', 'श्रेणीको नाम')}
              style={field}
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
            />

            <input
              placeholder={tr(
                'Description (optional)',
                'विवरण (वैकल्पिक)'
              )}
              style={field}
              value={categoryDescription}
              onChange={(e) => setCategoryDescription(e.target.value)}
            />

            <button
              disabled={busy}
              style={{ ...button, background: '#d4a64a' }}
            >
              {busy
                ? tr('Saving...', 'सेभ हुँदैछ...')
                : tr('Add Category', 'श्रेणी थप्नुहोस्')}
            </button>
          </form>

          <div
            style={{
              background: 'white',
              borderRadius: 12,
              overflowX: 'auto',
            }}
          >
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                minWidth: 500,
              }}
            >
              <thead>
                <tr style={{ background: '#f5f6f9', textAlign: 'left' }}>
                  {[
                    tr('Category', 'श्रेणी'),
                    tr('Description', 'विवरण'),
                    tr('Status', 'अवस्था'),
                    tr('Actions', 'कार्यहरू'),
                  ].map((h) => (
                    <th key={h} style={{ padding: 14, fontSize: 12 }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {categories.map((c) => (
                  <tr
                    key={c.id}
                    style={{ borderTop: '1px solid #edf0f4' }}
                  >
                    <td style={{ padding: 14 }}>
                      <strong>{c.name}</strong>
                    </td>

                    <td style={{ padding: 14 }}>
                      {c.description || '—'}
                    </td>

                    <td style={{ padding: 14 }}>
                      {c.is_active ? tr('Active', 'सक्रिय') : tr('Inactive', 'निष्क्रिय')}
                    </td>

                    <td style={{ padding: 14, whiteSpace: 'nowrap' }}>
                      <button
                        style={{
                          ...button,
                          background: '#edf1f7',
                          marginRight: 6,
                        }}
                        onClick={() => editCategory(c)}
                      >
                        {tr('Edit', 'सम्पादन')}
                      </button>

                      <button
                        style={{
                          ...button,
                          background: '#fff1e8',
                          color: '#9a4d20',
                        }}
                        disabled={busy}
                        onClick={() => void deleteCategory(c)}
                      >
                        {tr('Delete permanently', 'स्थायी रूपमा हटाउनुहोस्')}
                      </button>
                    </td>
                  </tr>
                ))}

                {categories.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      style={{
                        padding: 35,
                        textAlign: 'center',
                        color: '#8792a2',
                      }}
                    >
                      {tr(
                        'No categories yet. Add your first category.',
                        'अहिलेसम्म कुनै श्रेणी छैन। आफ्नो पहिलो श्रेणी थप्नुहोस्।'
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
