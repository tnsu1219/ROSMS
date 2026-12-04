import { supabase } from "./supabase";

function unwrap(result) {
  if (result.error) throw result.error;
  return result.data;
}

async function fetchAllRows(createQuery) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const result = await createQuery().range(offset, offset + pageSize - 1);
    if (result.error) return result;
    rows.push(...result.data);
    if (result.data.length < pageSize) break;
  }
  return { data: rows, error: null };
}

async function fetchRelatedRows(ids, createQuery) {
  const rows = [];
  const batchSize = 200;
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const result = await createQuery(ids.slice(offset, offset + batchSize));
    if (result.error) return result;
    rows.push(...result.data);
  }
  return { data: rows, error: null };
}

function missingRpcMigrationError(functionName, migrationName, prerequisiteMigration) {
  let projectHost = "";
  try {
    projectHost = new URL(import.meta.env.VITE_SUPABASE_URL).host;
  } catch {
    projectHost = "the configured Supabase project";
  }
  const migrations = prerequisiteMigration
    ? `${prerequisiteMigration} followed by ${migrationName}`
    : migrationName;
  return new Error(
    `Supabase project ${projectHost} does not expose public.${functionName}(uuid). Apply database migration${prerequisiteMigration ? "s" : ""} ${migrations} in this project's SQL Editor, then verify with select to_regprocedure('public.${functionName}(uuid)'); if the function exists but this error continues, run NOTIFY pgrst, 'reload schema'; and retry after the API schema refreshes.`,
  );
}

function getProductImageUrl(imagePath) {
  if (!imagePath) return null;
  return supabase.storage.from("rodas-product-images").getPublicUrl(imagePath).data.publicUrl;
}

async function uploadProductImage(organizationId, imageFile) {
  const extensionByType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const extension = extensionByType[imageFile?.type];
  if (!extension) {
    throw new Error("Choose a JPG, PNG, or WebP product image.");
  }
  if (imageFile.size > 5 * 1024 * 1024) {
    throw new Error("Product images must be 5 MB or smaller.");
  }
  if (!organizationId) {
    throw new Error("The product image could not be linked to a store.");
  }

  const imagePath = `${organizationId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage
    .from("rodas-product-images")
    .upload(imagePath, imageFile, {
      cacheControl: "31536000",
      contentType: imageFile.type,
      upsert: false,
    });
  if (error) {
    if (/bucket not found/i.test(error.message || "")) {
      throw new Error("Apply database migration 202611300001_product_images.sql before uploading product photos.");
    }
    throw error;
  }
  return imagePath;
}

async function removeUploadedProductImage(imagePath, operationError) {
  const { error: cleanupError } = await supabase.storage
    .from("rodas-product-images")
    .remove([imagePath]);
  if (cleanupError) {
    throw new Error(`${operationError.message} The uploaded image could not be removed: ${cleanupError.message}`);
  }
}

function isMissingPaymentMethodError(error) {
  return /payment_method.*(does not exist|could not find|schema cache)|column .*payment_method/i.test(
    `${error?.message || ""} ${error?.details || ""} ${error?.hint || ""}`,
  );
}

function isMissingSaleItemProductNameError(error) {
  return /column\s+sale_items\.product_name|sale_items\.product_name.*(does not exist|could not find|schema cache)/i.test(
    `${error?.message || ""} ${error?.details || ""} ${error?.hint || ""}`,
  );
}

async function fetchSaleItemRows(createQuery) {
  const migratedResult = await createQuery("id, sale_id, product_id, product_name, quantity, unit_price, unit_cost, line_total, product:products(name, sku, category, brand, model, color, storage_gb)");
  if (!migratedResult.error || !isMissingSaleItemProductNameError(migratedResult.error)) return migratedResult;
  return createQuery("id, sale_id, product_id, quantity, unit_price, unit_cost, line_total, product:products(name, sku, category, brand, model, color, storage_gb)");
}

async function listCustomerOrders(columns, filters = {}) {
  const applyFilters = (query) => {
    if (filters.customerId) query = query.eq("customer_id", filters.customerId);
    if (filters.branchIds) query = query.in("branch_id", filters.branchIds);
    return query.order("created_at", { ascending: false }).order("id", { ascending: false });
  };

  const fetchOrders = (selectedColumns) => filters.all
    ? fetchAllRows(() => applyFilters(supabase.from("customer_orders").select(selectedColumns)))
    : applyFilters(supabase.from("customer_orders").select(selectedColumns))
      .limit(filters.limit || 200);

  const first = await fetchOrders(columns);
  if (!first.error || !isMissingPaymentMethodError(first.error)) return first;

  return fetchOrders(
    "id, customer_id, branch_id, status, note, subtotal, tax, total, sales_id, created_at",
  );
}

async function teamRequest(body) {
  const isPublicAction = ["confirm-login", "customer-signup"].includes(body.action);
  let headers;
  if (!isPublicAction) {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.access_token) {
      throw new Error("Your session has expired. Sign in again to manage team members.");
    }
    headers = { Authorization: `Bearer ${session.access_token}` };
  }

  const invokePromise = supabase.functions.invoke("team-members", { body, headers });
  let invokeTimeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    invokeTimeoutId = setTimeout(
      () => reject(new Error("The team-management request took too long. Redeploy team-members or check its network configuration.")),
      12000,
    );
  });
  const { data, error } = await Promise.race([invokePromise, timeoutPromise])
    .finally(() => clearTimeout(invokeTimeoutId));
  if (error) {
    if (error.context instanceof Response) {
      let details;
      try {
        details = await error.context.clone().json();
      } catch {
        throw error;
      }
      if (typeof details?.error === "string") {
        if (isPublicAction && /^Sign in to manage team members\.$/i.test(details.error)) {
          throw new Error(
            "Customer account flows are blocked by an outdated team-members Edge Function. Deploy the current function to the Supabase project configured in this app.",
          );
        }
        if (/^Database error creating new user$/i.test(details.error)) {
          throw new Error(
            "The deployed team-members function or database trigger is out of date. Apply pending migrations through 202611270001_staff_invitation_trigger_lockdown.sql, then deploy the current team-members function to the same Supabase project.",
          );
        }
        throw new Error(details.error);
      }
    }
    throw error;
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

async function loadTeamMembers(profile, userId) {
  if (profile.role !== "admin") {
    const member = unwrap(await supabase.from("profiles")
      .select("id, full_name, email, role, branch_id")
      .eq("id", userId)
      .single());
    return { team: [member], teamManagementError: "" };
  }

  try {
    const result = await teamRequest({ action: "list" });
    return { team: result.team, teamManagementError: "" };
  } catch (error) {
    const status = error?.context?.status || error?.status;
    const functionUnavailable = /Failed to send a request to the Edge Function/i.test(error?.message || "") || status === 404;
    if (!functionUnavailable) throw error;
    const members = unwrap(await supabase.from("profiles")
      .select("id, full_name, email, role, branch_id")
      .eq("organization_id", profile.organization_id)
      .order("full_name"));
    return {
      team: members.map((member) => ({ ...member, status: "unknown" })),
      teamManagementError: status === 404
        ? "The team-management Edge Function is not deployed to this Supabase project."
        : error.message,
    };
  }
}

const categoryImages = {
  Bakery: "🍞",
  Beverages: "☕",
  Dairy: "🥛",
  Snacks: "🍫",
};

const categoryColors = {
  Bakery: "yellow",
  Beverages: "peach",
  Dairy: "mint",
  Snacks: "lavender",
};

export async function loadWorkspace(userId, requestedBranchId) {
  const profile = unwrap(await supabase
    .from("profiles")
    .select("id, organization_id, branch_id, full_name, email, role")
    .eq("id", userId)
    .single());

  const branches = unwrap(await supabase
    .from("branches")
    .select("id, name, address, active")
    .eq("organization_id", profile.organization_id)
    .eq("active", true)
    .order("name"));

  const allBranches = profile.role === "admin" && requestedBranchId === "all";
  const branchId = profile.role === "admin"
    ? allBranches ? "all" : requestedBranchId || profile.branch_id || branches[0]?.id
    : profile.branch_id;
  if (!branchId || (!allBranches && !branches.some((branch) => branch.id === branchId)) || (allBranches && branches.length === 0)) {
    throw new Error("No accessible branch is available for this account.");
  }
  const branchIds = allBranches ? branches.map((branch) => branch.id) : [branchId];
  const recentSalesQuery = profile.role === "admin"
    ? supabase.from("sales")
      .select("id, receipt_number, customer_name, payment_method, subtotal, total, cost_total, status, created_at, cashier_id, branch_id")
      .in("branch_id", branches.map((branch) => branch.id))
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(100)
    : null;
  const recentInventoryQuery = profile.role === "admin" && !allBranches
    ? fetchAllRows(() => supabase.from("inventory")
      .select("branch_id, product_id, quantity")
      .in("branch_id", branches.map((branch) => branch.id))
      .order("branch_id")
      .order("product_id"))
    : null;
  const loadWorkspaceSales = () => {
    const createQuery = () => supabase.from("sales")
      .select("id, receipt_number, customer_name, payment_method, subtotal, total, cost_total, status, created_at, cashier_id, branch_id")
      .in("branch_id", branchIds)
      .gte("created_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    return fetchAllRows(createQuery);
  };
  const loadWorkspaceExpenses = () => {
    const createQuery = () => supabase.from("expenses")
      .select("id, title, category, amount, incurred_on, created_at, created_by, branch_id")
      .in("branch_id", branchIds)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    return allBranches ? fetchAllRows(createQuery) : createQuery().limit(100);
  };

  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const end = new Date();
  end.setDate(end.getDate() + 1);
  end.setHours(0, 0, 0, 0);

  const [organizationResult, productsResult, inventoryResult, salesResult, expensesResult, teamResult, customersResult, ordersResult, recentSalesResult, recentInventoryResult] = await Promise.all([
    supabase.from("organizations").select("name, tax_rate, currency, telebirr_account_name, telebirr_account_number, cbe_birr_account_name, cbe_birr_account_number").eq("id", profile.organization_id).single(),
    fetchAllRows(() => supabase.from("products").select("id, sku, name, category, price, cost, active, brand, model, color, storage_gb, image_path").eq("organization_id", profile.organization_id).eq("active", true).order("name").order("id")),
    fetchAllRows(() => supabase.from("inventory").select("branch_id, product_id, quantity, reorder_level").in("branch_id", branchIds).order("branch_id").order("product_id")),
    loadWorkspaceSales(),
    loadWorkspaceExpenses(),
    loadTeamMembers(profile, userId),
    fetchAllRows(() => supabase.from("customers").select("id, name, email, phone, address, notes, branch_id, auth_user_id").order("name").order("id")),
    listCustomerOrders(
      "id, customer_id, branch_id, status, note, subtotal, tax, total, sales_id, payment_method, payment_status, payment_reference, created_at",
      { branchIds, all: true },
    ),
    recentSalesQuery || Promise.resolve(null),
    recentInventoryQuery || Promise.resolve(null),
  ]);

  const organization = unwrap(organizationResult);
  const inventory = unwrap(inventoryResult);
  const customers = unwrap(customersResult);
  const rawOrders = unwrap(ordersResult);
  const rawSales = unwrap(salesResult);
  const rawRecentSales = recentSalesResult ? unwrap(recentSalesResult) : rawSales.slice(0, 100);
  const recentInventory = recentInventoryResult ? unwrap(recentInventoryResult) : inventory;
  const allRawSales = rawRecentSales;
  const inventoryByBranchProduct = new Map(
    [...inventory, ...recentInventory].map((row) => [`${row.branch_id}:${row.product_id}`, Number(row.quantity)]),
  );
  const saleBranchById = new Map(allRawSales.map((sale) => [sale.id, sale.branch_id]));
  const [orderItemResult, saleItemResult] = await Promise.all([
    fetchRelatedRows(rawOrders.map((order) => order.id), (orderIds) => supabase.from("customer_order_items")
        .select("order_id, product_name, quantity, unit_price, line_total")
        .in("order_id", orderIds)),
    allRawSales.length
      ? fetchSaleItemRows((columns) => supabase.from("sale_items")
        .select(columns)
        .in("sale_id", allRawSales.map((sale) => sale.id)))
      : Promise.resolve({ data: [], error: null }),
  ]);
  const itemsByOrder = new Map();
  unwrap(orderItemResult).forEach((item) => {
    const items = itemsByOrder.get(item.order_id) || [];
    items.push(item);
    itemsByOrder.set(item.order_id, items);
  });
  const itemsBySale = new Map();
  unwrap(saleItemResult).forEach((item) => {
    const relatedProduct = Array.isArray(item.product) ? item.product[0] : item.product;
    const product = relatedProduct || {};
    const saleBranchId = saleBranchById.get(item.sale_id);
    const items = itemsBySale.get(item.sale_id) || [];
    items.push({
      id: item.id,
      productId: item.product_id,
      name: product.name || item.product_name || "Product",
      sku: product.sku || "",
      category: product.category || "General",
      brand: product.brand || "",
      model: product.model || "",
      deviceColor: product.color || "",
      storageGb: product.storage_gb,
      image: categoryImages[product.category] || "📦",
      color: categoryColors[product.category] || "blue",
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      unitCost: Number(item.unit_cost),
      lineTotal: Number(item.line_total),
      currentStock: inventoryByBranchProduct.get(`${saleBranchId}:${item.product_id}`) ?? 0,
    });
    itemsBySale.set(item.sale_id, items);
  });
  const branchesById = new Map(branches.map((branch) => [branch.id, branch.name]));
  const customersById = new Map(customers.map((customer) => [customer.id, customer.name]));
  const orders = rawOrders.map((order) => ({
    ...order,
    subtotal: Number(order.subtotal),
    tax: Number(order.tax),
    total: Number(order.total),
    customerName: customersById.get(order.customer_id) || "Customer",
    branchName: branchesById.get(order.branch_id) || "Branch",
    items: itemsByOrder.get(order.id) || [],
  }));
  const summaryResults = await Promise.all(branchIds.map((id) => supabase.rpc("get_dashboard_summary", {
    p_branch_id: id,
    p_start: start.toISOString(),
    p_end: end.toISOString(),
  })));
  const namesByBranchId = new Map(branches.map((branch) => [branch.id, branch.name]));
  const stockByProduct = new Map();
  inventory.forEach((row) => {
    const stockRows = stockByProduct.get(row.product_id) || [];
    stockRows.push(row);
    stockByProduct.set(row.product_id, stockRows);
  });
  const products = unwrap(productsResult).map((product) => {
    const stockRows = stockByProduct.get(product.id) || [];
    const stock = stockRows.reduce((total, row) => total + row.quantity, 0);
    const reorderLevel = allBranches
      ? stockRows.reduce((total, row) => total + row.reorder_level, 0)
      : stockRows[0]?.reorder_level ?? 0;
    const lowStockBranches = stockRows
      .filter((row) => row.quantity <= row.reorder_level)
      .map((row) => namesByBranchId.get(row.branch_id));
    return {
      ...product,
      price: Number(product.price),
      cost: Number(product.cost),
      deviceColor: product.color,
      storageGb: product.storage_gb,
      imagePath: product.image_path,
      imageUrl: getProductImageUrl(product.image_path),
      stock,
      reorderLevel,
      branchStocks: stockRows.map((row) => ({
        branchId: row.branch_id,
        branchName: namesByBranchId.get(row.branch_id) || "Branch",
        quantity: row.quantity,
        reorderLevel: row.reorder_level,
      })),
      isLowStock: allBranches ? lowStockBranches.length > 0 : stock <= reorderLevel,
      lowStockBranches,
      image: categoryImages[product.category] || "📦",
      color: categoryColors[product.category] || "blue",
    };
  });

  const team = teamResult.team;
  const teamById = new Map(team.map((member) => [member.id, member.full_name]));
  const mapSales = (rows) => rows.map((sale) => {
    const items = itemsBySale.get(sale.id) || [];
    return {
      saleId: sale.id,
      id: sale.receipt_number,
      customer: sale.customer_name,
      branch: namesByBranchId.get(sale.branch_id) || "Branch",
      date: sale.created_at,
      createdAt: sale.created_at,
      method: ({ cash: "Cash", card: "Card", mobile: "Mobile pay", telebirr: "Telebirr", cbe: "CBE Birr" })[sale.payment_method] || sale.payment_method,
      amount: Number(sale.total),
      grossProfit: sale.status === "completed" ? Number(sale.subtotal) - Number(sale.cost_total) : 0,
      status: sale.status === "completed" ? "Completed" : sale.status,
      cashier: teamById.get(sale.cashier_id) || "Team member",
      totalQuantity: items.reduce((total, item) => total + item.quantity, 0),
      items,
    };
  });
  const sales = mapSales(rawSales);
  const recentSales = mapSales(rawRecentSales);
  const expenses = unwrap(expensesResult).map((expense) => ({
    id: expense.id.slice(0, 8).toUpperCase(),
    customer: expense.title,
    branch: namesByBranchId.get(expense.branch_id) || "Branch",
    date: expense.incurred_on,
    method: expense.category,
    amount: Number(expense.amount),
    status: "Completed",
    createdBy: teamById.get(expense.created_by) || "Team member",
  }));

  const summary = summaryResults
    .map((result) => unwrap(result)[0])
    .filter(Boolean)
    .reduce((total, row) => ({
      sales_count: total.sales_count + Number(row.sales_count || 0),
      revenue: total.revenue + Number(row.revenue || 0),
      gross_profit: total.gross_profit + Number(row.gross_profit || 0),
      expenses: total.expenses + Number(row.expenses || 0),
    }), { sales_count: 0, revenue: 0, gross_profit: 0, expenses: 0 });

  return {
    profile,
    organization,
    branches,
    branchId,
    products,
    sales,
    recentSales,
    expenses,
    team,
    customers,
    orders,
    teamManagementError: teamResult.teamManagementError,
    summary,
  };
}

export async function loadSalesRegister({ branchIds, branches, date }) {
  if (!Array.isArray(branchIds) || branchIds.length === 0) {
    throw new Error("Select an accessible branch to load the sales register.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
    throw new Error("Choose a valid date for the sales register.");
  }
  const [year, month, day] = date.split("-").map(Number);
  const start = new Date(year, month - 1, day);
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day) {
    throw new Error("Choose a valid date for the sales register.");
  }
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  const pageSize = 1000;
  const rawSales = [];
  for (let offset = 0; ; offset += pageSize) {
    const batch = unwrap(await supabase.from("sales")
      .select("id, receipt_number, customer_name, payment_method, subtotal, total, cost_total, status, created_at, cashier_id, branch_id")
      .in("branch_id", branchIds)
      .gte("created_at", start.toISOString())
      .lt("created_at", end.toISOString())
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1));
    rawSales.push(...batch);
    if (batch.length < pageSize) break;
  }
  if (rawSales.length === 0) return [];

  const saleItems = [];
  const saleIdBatchSize = 200;
  for (let offset = 0; offset < rawSales.length; offset += saleIdBatchSize) {
    const saleIds = rawSales.slice(offset, offset + saleIdBatchSize).map((sale) => sale.id);
    saleItems.push(...unwrap(await fetchSaleItemRows((columns) => supabase.from("sale_items")
      .select(columns)
      .in("sale_id", saleIds))));
  }

  const productIds = [...new Set(saleItems.map((item) => item.product_id).filter(Boolean))];
  const inventoryRows = [];
  for (let offset = 0; offset < productIds.length; offset += saleIdBatchSize) {
    inventoryRows.push(...unwrap(await     supabase.from("inventory")
      .select("branch_id, product_id, quantity")
      .in("branch_id", branchIds)
      .in("product_id", productIds.slice(offset, offset + saleIdBatchSize))));
  }

  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const inventoryByBranchProduct = new Map(
    inventoryRows.map((row) => [`${row.branch_id}:${row.product_id}`, Number(row.quantity)]),
  );
  const saleBranchById = new Map(rawSales.map((sale) => [sale.id, sale.branch_id]));
  const itemsBySale = new Map();
  saleItems.forEach((item) => {
    const relatedProduct = Array.isArray(item.product) ? item.product[0] : item.product;
    const product = relatedProduct || {};
    const items = itemsBySale.get(item.sale_id) || [];
    items.push({
      id: item.id,
      productId: item.product_id,
      name: product.name || item.product_name || "Product",
      sku: product.sku || "",
      category: product.category || "General",
      brand: product.brand || "",
      model: product.model || "",
      deviceColor: product.color || "",
      storageGb: product.storage_gb,
      image: categoryImages[product.category] || "📦",
      color: categoryColors[product.category] || "blue",
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      unitCost: Number(item.unit_cost),
      lineTotal: Number(item.line_total),
      currentStock: inventoryByBranchProduct.get(`${saleBranchById.get(item.sale_id)}:${item.product_id}`) ?? 0,
    });
    itemsBySale.set(item.sale_id, items);
  });

  return rawSales.map((sale) => {
    const items = itemsBySale.get(sale.id) || [];
    return {
      saleId: sale.id,
      id: sale.receipt_number,
      customer: sale.customer_name,
      branch: branchNames.get(sale.branch_id) || "Branch",
      date: sale.created_at,
      createdAt: sale.created_at,
      method: ({ cash: "Cash", card: "Card", mobile: "Mobile pay", telebirr: "Telebirr", cbe: "CBE Birr" })[sale.payment_method] || sale.payment_method,
      amount: Number(sale.total),
      grossProfit: sale.status === "completed" ? Number(sale.subtotal) - Number(sale.cost_total) : 0,
      status: sale.status === "completed" ? "Completed" : sale.status,
      cashierId: sale.cashier_id,
      totalQuantity: items.reduce((total, item) => total + item.quantity, 0),
      items,
    };
  });
}

export async function voidSale(saleId) {
  const { data, error } = await supabase.rpc("void_sale", { p_sale_id: saleId });
  if (error) {
    if (/Could not find the function|void_sale.*schema cache/i.test(error.message || "")) {
      throw missingRpcMigrationError("void_sale", "202612010001_admin_void_sales.sql");
    }
    throw error;
  }
  return data;
}

export async function deleteSalePermanently(saleId) {
  const { data, error } = await supabase.rpc("delete_sale_permanently", { p_sale_id: saleId });
  if (error) {
    if (/Could not find the function|delete_sale_permanently.*schema cache/i.test(error.message || "")) {
      throw missingRpcMigrationError(
        "delete_sale_permanently",
        "202612010002_admin_permanent_sale_delete.sql",
        "202612010001_admin_void_sales.sql",
      );
    }
    throw error;
  }
  return data;
}

export async function loadBranchProductSales({ branchIds, start, end }) {
  if (!Array.isArray(branchIds) || branchIds.length === 0) {
    throw new Error("Select at least one branch to load product sales.");
  }
  const startTime = new Date(start);
  const endTime = new Date(end);
  if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime()) || endTime <= startTime) {
    throw new Error("Choose a valid date range for product sales.");
  }

  const pageSize = 1000;
  const rawSales = [];
  for (let offset = 0; ; offset += pageSize) {
    const batch = unwrap(await supabase.from("sales")
      .select("id, branch_id")
      .in("branch_id", branchIds)
      .eq("status", "completed")
      .gte("created_at", startTime.toISOString())
      .lt("created_at", endTime.toISOString())
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1));
    rawSales.push(...batch);
    if (batch.length < pageSize) break;
  }
  if (rawSales.length === 0) return {};

  const branchBySaleId = new Map(rawSales.map((sale) => [sale.id, sale.branch_id]));
  const salesByBranchProduct = {};
  const saleIdBatchSize = 200;
  for (let offset = 0; offset < rawSales.length; offset += saleIdBatchSize) {
    const saleIds = rawSales.slice(offset, offset + saleIdBatchSize).map((sale) => sale.id);
    const items = unwrap(await supabase.from("sale_items")
      .select("sale_id, product_id, quantity")
      .in("sale_id", saleIds));
    items.forEach((item) => {
      const branchId = branchBySaleId.get(item.sale_id);
      if (!branchId || !item.product_id) return;
      const key = `${branchId}:${item.product_id}`;
      salesByBranchProduct[key] = (salesByBranchProduct[key] || 0) + Number(item.quantity);
    });
  }
  return salesByBranchProduct;
}

export async function listCustomerSignupOrganizations() {
  return unwrap(await supabase.rpc("list_customer_signup_organizations"));
}

export async function loadPublicCustomerStorefront(organizationId) {
  const { data, error } = await supabase.rpc("list_public_customer_storefront", {
    p_organization_id: organizationId,
  });
  if (error) {
    if (/Could not find the function|function .*list_public_customer_storefront.*schema cache/i.test(error.message || "")) {
      throw new Error("Apply database migration 202612010003_public_customer_storefront.sql to the Supabase project configured in this app.");
    }
    throw error;
  }

  const rows = data || [];
  if (!rows.length) return { organization: null, branches: [], products: [] };

  const branchMap = new Map();
  const productMap = new Map();
  rows.forEach((row) => {
    if (!branchMap.has(row.branch_id)) {
      branchMap.set(row.branch_id, {
        id: row.branch_id,
        name: row.branch_name,
      });
    }
    if (!row.product_id) return;

    let product = productMap.get(row.product_id);
    if (!product) {
      product = {
        id: row.product_id,
        name: row.product_name,
        category: row.category,
        price: Number(row.price),
        brand: row.brand,
        model: row.model,
        deviceColor: row.color,
        storageGb: row.storage_gb,
        imagePath: row.image_path,
        imageUrl: getProductImageUrl(row.image_path),
        branchStocks: [],
        stock: 0,
        image: categoryImages[row.category] || "📦",
        color: categoryColors[row.category] || "blue",
      };
      productMap.set(row.product_id, product);
    }
    const quantity = Number(row.quantity || 0);
    product.branchStocks.push({ branchId: row.branch_id, quantity });
    product.stock += quantity;
  });

  const first = rows[0];
  return {
    organization: {
      id: first.organization_id,
      name: first.organization_name,
      currency: first.currency,
    },
    branches: [...branchMap.values()],
    products: [...productMap.values()],
  };
}

export async function createCustomerAccount({ fullName, email, password, phone, organizationId, branchId }) {
  return teamRequest({
    action: "customer-signup",
    fullName,
    email,
    password,
    phone,
    organizationId,
    branchId,
  });
}

export async function confirmUnverifiedAccount({ email }) {
  return teamRequest({ action: "confirm-login", email });
}

export async function loadCustomerPortal() {
  const { data: customerProfiles, error: customerProfileError } = await supabase.rpc("get_customer_portal_profile");
  if (customerProfileError) throw customerProfileError;
  const customer = customerProfiles?.[0];
  if (!customer) {
    throw new Error("The customer profile could not be loaded for this sign-in.");
  }
  if (!customer.organization_name || !customer.organization_currency) {
    throw new Error("Apply database migration 202611280003_customer_portal_store_details.sql to the Supabase project configured in this app.");
  }
  const [branchesResult, productsResult, inventoryResult, ordersResult, salesResult] = await Promise.all([
    supabase.from("branches").select("id, name, address").eq("organization_id", customer.organization_id).eq("active", true).order("name"),
    supabase.from("products").select("id, sku, name, category, price, brand, model, color, storage_gb, image_path").eq("organization_id", customer.organization_id).eq("active", true).order("name"),
    supabase.from("inventory").select("branch_id, product_id, quantity").eq("organization_id", customer.organization_id),
    listCustomerOrders(
      "id, customer_id, branch_id, status, note, subtotal, tax, total, sales_id, payment_method, payment_status, payment_reference, created_at",
      { customerId: customer.id, limit: 100 },
    ),
    supabase.from("sales").select("id, receipt_number, branch_id, customer_name, payment_method, subtotal, tax, total, status, created_at").eq("customer_id", customer.id).order("created_at", { ascending: false }).limit(100),
  ]);
  const organization = {
    id: customer.organization_id,
    name: customer.organization_name,
    currency: customer.organization_currency,
    tax_rate: Number(customer.organization_tax_rate),
    telebirr_account_name: customer.telebirr_account_name,
    telebirr_account_number: customer.telebirr_account_number,
    cbe_birr_account_name: customer.cbe_birr_account_name,
    cbe_birr_account_number: customer.cbe_birr_account_number,
  };
  const branches = unwrap(branchesResult);
  const inventory = unwrap(inventoryResult);
  const productRows = unwrap(productsResult);
  const rawOrders = unwrap(ordersResult);
  const salesRows = unwrap(salesResult);
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const activeBranchIds = new Set(branches.map((branch) => branch.id));
  const stockByProduct = new Map();
  inventory.forEach((row) => {
    if (!activeBranchIds.has(row.branch_id)) return;
    stockByProduct.set(row.product_id, (stockByProduct.get(row.product_id) || 0) + Number(row.quantity));
  });
  const products = productRows.map((product) => ({
    ...product,
    price: Number(product.price),
    storageGb: product.storage_gb,
    deviceColor: product.color,
    imagePath: product.image_path,
    imageUrl: getProductImageUrl(product.image_path),
    stock: stockByProduct.get(product.id) || 0,
    branchStocks: inventory
      .filter((row) => row.product_id === product.id && activeBranchIds.has(row.branch_id))
      .map((row) => ({ branchId: row.branch_id, quantity: Number(row.quantity) })),
    image: categoryImages[product.category] || "📦",
    color: categoryColors[product.category] || "blue",
  }));

  const orderIds = rawOrders.map((order) => order.id);
  const saleIds = salesRows.map((sale) => sale.id);
  const [orderItemsResult, saleItemsResult] = await Promise.all([
    orderIds.length
      ? supabase.from("customer_order_items").select("order_id, product_name, quantity, unit_price, line_total").in("order_id", orderIds)
      : Promise.resolve({ data: [], error: null }),
    saleIds.length
      ? fetchSaleItemRows((columns) => supabase.from("sale_items")
        .select(columns.includes("product_name")
          ? "id, sale_id, product_id, product_name, quantity, unit_price, unit_cost, line_total, product:products(name, sku, category, brand, model, color, storage_gb)"
          : "id, sale_id, product_id, quantity, unit_price, unit_cost, line_total, product:products(name, sku, category, brand, model, color, storage_gb)")
        .in("sale_id", saleIds))
      : Promise.resolve({ data: [], error: null }),
  ]);
  const orderItemsById = new Map();
  unwrap(orderItemsResult).forEach((item) => {
    const items = orderItemsById.get(item.order_id) || [];
    items.push(item);
    orderItemsById.set(item.order_id, items);
  });
  const saleItemsById = new Map();
  unwrap(saleItemsResult).forEach((item) => {
    const items = saleItemsById.get(item.sale_id) || [];
    items.push(item);
    saleItemsById.set(item.sale_id, items);
  });
  return {
    customer: { ...customer, branchId: customer.branch_id || "" },
    organization,
    branches,
    products,
    orders: rawOrders.map((order) => ({
      ...order,
      subtotal: Number(order.subtotal),
      tax: Number(order.tax),
      total: Number(order.total),
      branchName: branchNames.get(order.branch_id) || "Branch",
      items: orderItemsById.get(order.id) || [],
    })),
    purchases: salesRows.map((sale) => ({
      ...sale,
      subtotal: Number(sale.subtotal),
      tax: Number(sale.tax),
      total: Number(sale.total),
      branchName: branchNames.get(sale.branch_id) || "Branch",
      items: saleItemsById.get(sale.id) || [],
    })),
  };
}

export async function createManagedCustomer({ fullName, email, password, phone, branchId }) {
  return teamRequest({
    action: "create-customer",
    fullName,
    email,
    password,
    phone,
    branchId,
  });
}

export async function updateManagedCustomer({ customerId, fullName, email, phone, address, branchId }) {
  return teamRequest({
    action: "update-customer",
    customerId,
    fullName,
    email,
    phone,
    address,
    branchId,
  });
}

export async function deleteManagedCustomer({ customerId }) {
  return teamRequest({
    action: "delete-customer",
    customerId,
  });
}

export async function updateCustomerProfile({ customerId, name, phone, address }) {
  return unwrap(await supabase.from("customers").update({
    name,
    phone: phone || null,
    address: address || null,
  }).eq("id", customerId).select("id").single());
}

export async function createCustomerOrder({ branchId, items, note, paymentMethod }) {
  const parameters = {
    p_branch_id: branchId,
    p_items: items.map(({ id, quantity }) => ({ product_id: id, quantity })),
    p_note: note || null,
    p_payment_method: paymentMethod || "cash",
  };
  const withPaymentMethod = await supabase.rpc("create_customer_order", parameters);
  if (!withPaymentMethod.error) return unwrap(withPaymentMethod);
  const paymentError = `${withPaymentMethod.error.message || ""} ${withPaymentMethod.error.details || ""}`;
  if (!/Could not find the function|function .*create_customer_order.*does not exist|p_payment_method/i.test(paymentError)) {
    throw withPaymentMethod.error;
  }
  if (paymentMethod === "telebirr" || paymentMethod === "cbe") {
    throw new Error("Apply the customer order payment migrations before accepting Telebirr or CBE Birr transfers.");
  }

  return unwrap(await supabase.rpc("create_customer_order", {
    p_branch_id: branchId,
    p_items: items.map(({ id, quantity }) => ({ product_id: id, quantity })),
    p_note: note || null,
  }));
}

export async function submitCustomerOrderPaymentReference({ orderId, reference }) {
  return unwrap(await supabase.rpc("submit_customer_order_payment_reference", {
    p_order_id: orderId,
    p_reference: reference,
  }));
}

export async function reviewCustomerOrderPayment({ orderId, approved }) {
  return unwrap(await supabase.rpc("review_customer_order_payment", {
    p_order_id: orderId,
    p_approved: approved,
  }));
}

export async function updateCustomerOrderStatus({ orderId, status, paymentMethod }) {
  return unwrap(await supabase.rpc("update_customer_order_status", {
    p_order_id: orderId,
    p_status: status,
    p_payment_method: paymentMethod || null,
  }));
}

export async function createProduct({ organizationId, branchId, sku, name, category, price, cost, quantity, reorderLevel, brand, model, color, storageGb, imageFile }) {
  if (!branchId) throw new Error("Select a branch before adding the product.");
  if (!name?.trim()) throw new Error("Product name is required.");
  if (!Number.isFinite(price) || price <= 0) throw new Error("Selling price must be greater than zero.");
  if (!Number.isFinite(cost) || cost < 0) throw new Error("Cost price cannot be negative.");
  if (!Number.isInteger(quantity) || quantity < 0) throw new Error("Opening stock must be a whole number of zero or more.");
  if (!Number.isInteger(reorderLevel) || reorderLevel < 0) throw new Error("Low-stock alert must be a whole number of zero or more.");
  if (storageGb !== "" && storageGb != null && (!Number.isInteger(Number(storageGb)) || Number(storageGb) <= 0)) {
    throw new Error("Storage must be a positive whole number.");
  }

  let imagePath = null;
  if (imageFile) {
    imagePath = await uploadProductImage(organizationId, imageFile);
  }

  const result = await supabase.rpc("create_product_with_details", {
    p_branch_id: branchId,
    p_sku: sku,
    p_name: name,
    p_category: category,
    p_price: price,
    p_cost: cost,
    p_initial_quantity: quantity,
    p_reorder_level: reorderLevel,
    p_brand: brand || null,
    p_model: model || null,
    p_color: color || null,
    p_storage_gb: storageGb ? Number(storageGb) : null,
    p_image_path: imagePath,
  });
  if (result.error) {
    if (imagePath) {
      await removeUploadedProductImage(imagePath, result.error);
    }
    if (/Could not find the function|create_product_with_details.*schema cache/i.test(result.error.message || "")) {
      throw new Error("Apply database migration 202611300001_product_images.sql before adding products.");
    }
    throw result.error;
  }
  return result.data;
}

export async function archiveProduct(productId) {
  const result = await supabase.rpc("archive_product", {
    p_product_id: productId,
  });
  if (result.error) {
    if (/Could not find the function|archive_product.*schema cache/i.test(result.error.message || "")) {
      throw new Error("Apply database migration 202611300004_product_archive.sql before removing products.");
    }
    throw result.error;
  }
  return result.data;
}

export async function deleteProductPermanently(productId) {
  const result = await supabase.rpc("delete_product_preserving_history", {
    p_product_id: productId,
  });
  if (result.error) {
    if (/Could not find the function|delete_product_preserving_history.*schema cache/i.test(result.error.message || "")) {
      throw new Error("Apply database migration 202612030002_product_delete_preserve_history.sql before permanently deleting products.");
    }
    if (/Product has stock or historical records and cannot be permanently deleted/i.test(result.error.message || "")) {
      throw new Error("The deployed database is still using the old permanent-delete function. Apply database migration 202612030002_product_delete_preserve_history.sql and run NOTIFY pgrst, 'reload schema';.");
    }
    throw result.error;
  }

  if (!result.data) return { cleanupError: "" };
  try {
    const { error } = await supabase.storage
      .from("rodas-product-images")
      .remove([result.data]);
    return { cleanupError: error?.message || "" };
  } catch (cleanupError) {
    return { cleanupError: cleanupError instanceof Error ? cleanupError.message : String(cleanupError) };
  }
}

export async function updateProductImage({ organizationId, productId, imagePath: previousImagePath, imageFile }) {
  const imagePath = await uploadProductImage(organizationId, imageFile);
  const result = await supabase.from("products")
    .update({ image_path: imagePath })
    .eq("id", productId)
    .eq("organization_id", organizationId)
    .select("id")
    .single();

  if (result.error) {
    await removeUploadedProductImage(imagePath, result.error);
    throw result.error;
  }

  if (previousImagePath) {
    const { error: cleanupError } = await supabase.storage
      .from("rodas-product-images")
      .remove([previousImagePath]);
    return { cleanupError: cleanupError?.message || "" };
  }

  return { cleanupError: "" };
}

export async function adjustStock({ branchId, productId, quantityDelta, reorderLevel }) {
  const result = await supabase.rpc("adjust_stock", {
    p_branch_id: branchId,
    p_product_id: productId,
    p_quantity_delta: quantityDelta,
    p_reorder_level: reorderLevel,
  });
  if (result.error) {
    if (/Could not find the function|adjust_stock.*schema cache/i.test(result.error.message || "")) {
      throw new Error("Apply database migrations 202611170001_initial_schema.sql and 202611180001_inventory_foundations.sql before adjusting inventory.");
    }
    throw result.error;
  }
  return result.data;
}

export async function createSale({ branchId, items, paymentMethod, customerId, customerName }) {
  const normalizeSoldPrice = ({ unitPrice, price }) => {
    const rawUnitPrice = unitPrice ?? price;
    const enteredPrice = Number(rawUnitPrice);
    if (String(rawUnitPrice).trim() === "" || !Number.isFinite(enteredPrice) || enteredPrice < 0) {
      throw new Error("Enter a valid sold price for every item.");
    }
    const roundedPrice = Math.round((enteredPrice + Number.EPSILON) * 100) / 100;
    if (roundedPrice > 9999999999.99) throw new Error("The sold price exceeds the supported amount.");
    return roundedPrice;
  };
  const saleItems = items.filter((item) => !item.isNewSaleProduct).map(({ id, quantity, unitPrice, price }) => ({
    product_id: id,
    quantity,
    unit_price: normalizeSoldPrice({ unitPrice, price }),
  }));
  const newProducts = items.filter((item) => item.isNewSaleProduct).map((item) => {
    const details = item.newProductDetails;
    return {
      name: details.name,
      sku: details.sku || null,
      brand: details.brand || null,
      model: details.model || null,
      color: details.color || null,
      storage_gb: details.storageGb || null,
      cost: details.cost,
      quantity_on_hand: details.quantityOnHand,
      quantity_sold: item.quantity,
      unit_price: normalizeSoldPrice(item),
      reorder_level: details.reorderLevel,
    };
  });
  if (newProducts.length) {
    const result = await supabase.rpc("create_sale_with_new_products", {
      p_branch_id: branchId,
      p_items: saleItems,
      p_new_products: newProducts,
      p_payment_method: paymentMethod,
      p_customer_name: customerName || null,
      p_customer_id: customerId || null,
    });
    if (result.error) {
      if (/Could not find the function|create_sale_with_new_products.*schema cache/i.test(result.error.message || "")) {
        throw new Error("Apply database migration 202611300003_quick_sale_products.sql before adding new phones during a sale.");
      }
      throw result.error;
    }
    return result.data;
  }
  return unwrap(await supabase.rpc("create_sale", {
    p_branch_id: branchId,
    p_items: saleItems,
    p_payment_method: paymentMethod,
    p_customer_name: customerName || null,
    p_customer_id: customerId || null,
  }));
}

export async function createExpense({ organizationId, branchId, userId, title, category, amount }) {
  return unwrap(await supabase.from("expenses").insert({
    organization_id: organizationId,
    branch_id: branchId,
    created_by: userId,
    title,
    category,
    amount,
  }).select("id").single());
}

export async function createBranch({ organizationId, name, address }) {
  return unwrap(await supabase.from("branches").insert({
    organization_id: organizationId,
    name,
    address,
  }).select("id").single());
}

export async function updateOrganization({
  organizationId,
  name,
  taxRate,
  currency,
  telebirrAccountName,
  telebirrAccountNumber,
  cbeBirrAccountName,
  cbeBirrAccountNumber,
}) {
  return unwrap(await supabase.from("organizations").update({
    name,
    tax_rate: taxRate,
    currency,
    telebirr_account_name: telebirrAccountName || null,
    telebirr_account_number: telebirrAccountNumber || null,
    cbe_birr_account_name: cbeBirrAccountName || null,
    cbe_birr_account_number: cbeBirrAccountNumber || null,
  }).eq("id", organizationId).select("id").single());
}

export async function inviteTeamMember({ fullName, email, password, role, branchId }) {
  return teamRequest({ action: "invite", fullName, email, password, role, branchId });
}

export async function assignTeamMemberBranch({ userId, branchId }) {
  return teamRequest({ action: "assign-branch", userId, branchId });
}

export async function updateTeamMember({ userId, fullName, role, branchId }) {
  return teamRequest({ action: "update", userId, fullName, role, branchId });
}

export async function removeTeamMember({ userId }) {
  return teamRequest({ action: "remove", userId });
}
