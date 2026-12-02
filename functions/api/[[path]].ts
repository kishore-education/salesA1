type Env = {
  DB: D1Database
}

type CustomerRow = {
  id: number
  name: string
  phone: string | null
  address?: string | null
  created_at?: string
}

type ProductRow = {
  id: number
  gas_type: string
  size_kg: number
  selling_price?: number
  cost_price?: number
}

type OrderRow = {
  id: number
  customer_id: number
  order_date: string
  note: string | null
  qty_12kg: number
  qty_17kg: number
  product_id: number | null
  quantity: number | null
  gas_type: string | null
  size_kg: number | null
}

type ChatRow = {
  sent_at: string
  body: string
}

type OrderItemRow = {
  product_id: number
  gas_type: string
  size_kg: number
  quantity: number
}

const CYLINDER_SIZES = [5, 12, 17, 19]
const CATALOG_ORDER = [
  ['Total', 12], ['Total', 17], ['Indian', 5], ['Bharath', 5],
  ['HP', 5], ['Indian', 19], ['Bharath', 19], ['HP', 19],
] as const
const PHONE_PATTERN = /(?<!\d)(?:\+?91[\s.-]?)?([6-9](?:[\s.-]?\d){9})(?!\d)/g
const SIZE_PATTERN = /(?<!\d)(5|12|17|19)\s*kg\b/gi

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status })
}

function error(detail: string, status: number): Response {
  return json({ detail }, status)
}

function isCatalogProduct(gasType: string, sizeKg: number): boolean {
  return CATALOG_ORDER.some(([type, size]) => type === gasType && size === sizeKg)
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}

function normalizePhone(value: string): string | null {
  let digits = value.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  if (digits.length !== 10 || !/[6-9]/.test(digits[0])) return null
  return `+91${digits}`
}

function extractOrderSignals(body: string): Map<string, Set<number>> {
  const phones = [...body.matchAll(PHONE_PATTERN)]
  const sizes = [...body.matchAll(SIZE_PATTERN)]
  const signals = new Map<string, Set<number>>()
  for (const size of sizes) {
    const sizeIndex = size.index ?? 0
    const nearest = phones.reduce<RegExpMatchArray | null>((best, phone) => {
      if (!best) return phone
      const distance = Math.abs(
        (phone.index ?? 0) + phone[0].length / 2 - sizeIndex - size[0].length / 2,
      )
      const bestDistance = Math.abs(
        (best.index ?? 0) + best[0].length / 2 - sizeIndex - size[0].length / 2,
      )
      return distance < bestDistance ? phone : best
    }, null)
    if (!nearest) continue
    const phone = normalizePhone(nearest[0])
    if (!phone) continue
    const sizesForPhone = signals.get(phone) ?? new Set<number>()
    sizesForPhone.add(Number(size[1]))
    signals.set(phone, sizesForPhone)
  }
  return signals
}

function agencyToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

function daysBetween(earlier: string, later: string): number {
  return (Date.parse(`${later}T00:00:00.000Z`) - Date.parse(`${earlier}T00:00:00.000Z`)) / 86_400_000
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

function customerSegment(dates: string[], today: string): string {
  const lastOrder = dates.at(-1)
  if (!lastOrder) return 'New'
  if (daysBetween(lastOrder, today) >= 30) return 'Dormant'
  if (dates.length === 1) return 'One-time'
  return 'Regular'
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const payload: unknown = await request.json()
    return payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

async function listProducts(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT id, gas_type, size_kg FROM products',
  ).all<ProductRow>()
  const byKey = new Map(results.map((product) => [`${product.gas_type}:${product.size_kg}`, product]))
  const products = CATALOG_ORDER
    .map(([gasType, sizeKg]) => byKey.get(`${gasType}:${sizeKg}`))
    .filter((product): product is ProductRow => Boolean(product))
  return json(products)
}

async function createProduct(request: Request, env: Env): Promise<Response> {
  const payload = await readJson(request)
  if (!payload || typeof payload.gas_type !== 'string' || !Number.isInteger(payload.size_kg)) {
    return error('Invalid product details', 422)
  }
  const gasType = payload.gas_type.trim()
  const sizeKg = payload.size_kg as number
  if (!gasType || gasType.length > 80) return error('Gas type cannot be blank', 422)
  if (!isCatalogProduct(gasType, sizeKg)) {
    return error('That gas product is not in the active catalog', 422)
  }
  const existing = await env.DB.prepare(
    'SELECT id FROM products WHERE gas_type = ? AND size_kg = ?',
  ).bind(gasType, sizeKg).first()
  if (existing) return error('That gas type and cylinder size already exist', 409)

  const product = await env.DB.prepare(
    'INSERT INTO products (gas_type, size_kg) VALUES (?, ?) RETURNING id, gas_type, size_kg',
  ).bind(gasType, sizeKg).first<ProductRow>()
  if (!product) throw new Error('D1 did not return the new product')
  return json(product, 201)
}

async function listCustomers(env: Env): Promise<Response> {
  const [customersResult, ordersResult, messagesResult] = await Promise.all([
    env.DB.prepare('SELECT id, name, phone FROM customers ORDER BY name').all<CustomerRow>(),
    env.DB.prepare('SELECT customer_id, order_date FROM orders').all<{ customer_id: number; order_date: string }>(),
    env.DB.prepare('SELECT sent_at, body FROM whatsapp_messages').all<ChatRow>(),
  ])
  const customerByPhone = new Map<string, number>()
  const orderDates = new Map<number, string[]>()
  const chatDates = new Map<number, Set<string>>()
  for (const customer of customersResult.results) {
    const phone = normalizePhone(customer.phone ?? '')
    if (phone) customerByPhone.set(phone, customer.id)
  }
  for (const order of ordersResult.results) {
    const dates = orderDates.get(order.customer_id) ?? []
    dates.push(order.order_date)
    orderDates.set(order.customer_id, dates)
  }
  for (const message of messagesResult.results) {
    for (const phone of extractOrderSignals(message.body).keys()) {
      const customerId = customerByPhone.get(phone)
      if (customerId === undefined) continue
      const dates = chatDates.get(customerId) ?? new Set<string>()
      dates.add(message.sent_at.slice(0, 10))
      chatDates.set(customerId, dates)
    }
  }

  const today = agencyToday()
  return json(customersResult.results.map((customer) => {
    const dates = orderDates.get(customer.id) ?? []
    const customerChatDates = [...(chatDates.get(customer.id) ?? [])].sort()
    const allActivityDates = [...new Set([...dates, ...customerChatDates])].sort()
    return {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      last_order_date: dates.sort().at(-1) ?? null,
      last_chat_activity: customerChatDates.at(-1) ?? null,
      order_count: dates.length,
      chat_signals: customerChatDates.length,
      segment: customerSegment(allActivityDates, today),
    }
  }))
}

async function createCustomer(request: Request, env: Env): Promise<Response> {
  const payload = await readJson(request)
  if (!payload || typeof payload.name !== 'string') return error('Invalid customer details', 422)
  const name = payload.name.trim()
  const phone = payload.phone === undefined || payload.phone === null ? null : payload.phone
  const address = payload.address === undefined || payload.address === null ? null : payload.address
  if (!name || name.length > 160) return error('Name must be between 1 and 160 characters', 422)
  if (phone !== null && (typeof phone !== 'string' || phone.length > 32)) {
    return error('Phone must be 32 characters or fewer', 422)
  }
  if (address !== null && (typeof address !== 'string' || address.length > 255)) {
    return error('Address must be 255 characters or fewer', 422)
  }
  const customer = await env.DB.prepare(
    'INSERT INTO customers (name, phone, address) VALUES (?, ?, ?) RETURNING id, name, phone, address, created_at',
  ).bind(name, phone, address).first<CustomerRow>()
  if (!customer) throw new Error('D1 did not return the new customer')
  return json(customer, 201)
}

function orderOut(
  row: OrderRow & { customer_name: string },
  items: OrderItemRow[],
): object {
  return {
    id: row.id,
    customer_id: row.customer_id,
    customer_name: row.customer_name,
    order_date: row.order_date,
    note: row.note,
    items: items.map((item) => ({
      product_id: item.product_id,
      gas_type: item.gas_type,
      size_kg: item.size_kg,
      quantity: item.quantity,
      label: `${item.gas_type} · ${item.size_kg} kg`,
    })),
  }
}

async function listOrders(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const fromDate = url.searchParams.get('from_date')
  const toDate = url.searchParams.get('to_date')
  if ((fromDate && !validDate(fromDate)) || (toDate && !validDate(toDate))) {
    return error('Dates must use YYYY-MM-DD format', 422)
  }
  let query = `
    SELECT o.id, o.customer_id, o.order_date, o.note, o.qty_12kg, o.qty_17kg,
           c.name AS customer_name,
           oi.product_id, oi.quantity, p.gas_type, p.size_kg
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    LEFT JOIN order_items oi ON oi.order_id = o.id
    LEFT JOIN products p ON p.id = oi.product_id`
  const filters: string[] = []
  const values: string[] = []
  if (fromDate) {
    filters.push('o.order_date >= ?')
    values.push(fromDate)
  }
  if (toDate) {
    filters.push('o.order_date <= ?')
    values.push(toDate)
  }
  if (filters.length) query += ` WHERE ${filters.join(' AND ')}`
  query += ' ORDER BY o.order_date DESC, o.id DESC'
  const [ordersResult, legacyProductsResult] = await Promise.all([
    env.DB.prepare(query).bind(...values).all<OrderRow & { customer_name: string }>(),
    env.DB.prepare(
      "SELECT id, gas_type, size_kg FROM products WHERE gas_type = 'LPG' AND size_kg IN (12, 17)",
    ).all<ProductRow>(),
  ])
  const legacyProducts = new Map(legacyProductsResult.results.map((product) => [product.size_kg, product]))
  const orders = new Map<number, { row: OrderRow & { customer_name: string }; items: OrderItemRow[] }>()
  for (const row of ordersResult.results) {
    const order = orders.get(row.id) ?? { row, items: [] }
    if (row.product_id && row.gas_type && row.size_kg !== null && row.quantity !== null) {
      order.items.push({
        product_id: row.product_id,
        gas_type: row.gas_type,
        size_kg: row.size_kg,
        quantity: row.quantity,
      })
    }
    orders.set(row.id, order)
  }
  return json([...orders.values()].map(({ row, items }) => {
    if (items.length === 0) {
      for (const [size, quantity] of [[12, row.qty_12kg], [17, row.qty_17kg]] as const) {
        const product = legacyProducts.get(size)
        if (quantity > 0 && product) {
          items.push({
            product_id: product.id,
            gas_type: product.gas_type,
            size_kg: product.size_kg,
            quantity,
          })
        }
      }
    }
    return orderOut(row, items)
  }))
}

async function createOrder(request: Request, env: Env): Promise<Response> {
  const payload = await readJson(request)
  if (
    !payload
    || !Number.isInteger(payload.customer_id)
    || !validDate(payload.order_date)
    || !Array.isArray(payload.items)
  ) return error('Invalid order details', 422)
  if (payload.items.length === 0) return error('Add at least one cylinder to the order', 422)
  if (payload.items.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    return error('Each order item must be an object', 422)
  }
  if (payload.note !== undefined && payload.note !== null
    && (typeof payload.note !== 'string' || payload.note.length > 500)) {
    return error('Order note must be 500 characters or fewer', 422)
  }
  const requestedItems = payload.items as Array<Record<string, unknown>>
  if (requestedItems.some((item) =>
    !Number.isInteger(item.product_id) || !Number.isInteger(item.quantity) || Number(item.quantity) <= 0
  )) return error('Each item needs a product and a positive integer quantity', 422)
  const productIds = requestedItems.map((item) => Number(item.product_id))
  if (new Set(productIds).size !== productIds.length) {
    return error('Each gas product can only appear once per order', 422)
  }
  const customer = await env.DB.prepare(
    'SELECT id, name FROM customers WHERE id = ?',
  ).bind(payload.customer_id).first<CustomerRow>()
  if (!customer) return error('Customer not found', 404)

  const placeholders = productIds.map(() => '?').join(', ')
  const { results: products } = await env.DB.prepare(
    `SELECT id, gas_type, size_kg FROM products WHERE id IN (${placeholders})`,
  ).bind(...productIds).all<ProductRow>()
  if (products.length !== productIds.length) return error('A gas product was not found', 404)
  if (products.some((product) => !isCatalogProduct(product.gas_type, product.size_kg))) {
    return error('Only products in the active catalog can be ordered', 422)
  }

  const order = await env.DB.prepare(`
    INSERT INTO orders (customer_id, order_date, note, total_amount, total_cost)
    VALUES (?, ?, ?, 0, 0)
    RETURNING id
  `).bind(payload.customer_id, payload.order_date, payload.note ?? null).first<{ id: number }>()
  if (!order) throw new Error('D1 did not return the new order ID')

  try {
    await env.DB.batch(requestedItems.map((item) => env.DB.prepare(`
      INSERT INTO order_items
        (order_id, product_id, quantity, unit_selling_price, unit_cost_price)
      VALUES (?, ?, ?, 0, 0)
    `).bind(order.id, item.product_id, item.quantity)))
  } catch (cause) {
    await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(order.id).run()
    throw cause
  }
  const productById = new Map(products.map((product) => [product.id, product]))
  return json({
    id: order.id,
    customer_id: customer.id,
    customer_name: customer.name,
    order_date: payload.order_date,
    note: payload.note ?? null,
    items: requestedItems.map((item) => {
      const product = productById.get(Number(item.product_id))!
      return {
        product_id: product.id,
        gas_type: product.gas_type,
        size_kg: product.size_kg,
        quantity: item.quantity,
        label: `${product.gas_type} · ${product.size_kg} kg`,
      }
    }),
  }, 201)
}

async function dashboard(env: Env): Promise<Response> {
  const [ordersResult, customersResult, messagesResult, productsResult] = await Promise.all([
    env.DB.prepare(`
      SELECT o.id, o.customer_id, o.order_date, o.qty_12kg, o.qty_17kg,
             oi.product_id, oi.quantity, p.gas_type, p.size_kg
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN products p ON p.id = oi.product_id
      ORDER BY o.order_date
    `).all<OrderRow>(),
    env.DB.prepare('SELECT id, name, phone FROM customers').all<CustomerRow>(),
    env.DB.prepare('SELECT sent_at, body FROM whatsapp_messages').all<ChatRow>(),
    env.DB.prepare('SELECT id, gas_type, size_kg FROM products').all<ProductRow>(),
  ])

  const today = agencyToday()
  const todayDate = new Date(`${today}T00:00:00.000Z`)
  const weekday = (todayDate.getUTCDay() + 6) % 7
  const weekStart = addDays(today, -weekday)
  const nextWeekStart = addDays(weekStart, 7)
  const customerById = new Map(customersResult.results.map((customer) => [customer.id, customer]))
  const customerByPhone = new Map<string, number>()
  for (const customer of customersResult.results) {
    const phone = normalizePhone(customer.phone ?? '')
    if (phone) customerByPhone.set(phone, customer.id)
  }
  const history = new Map<number, Map<string, Map<number, number>>>()
  const actualOrderDates = new Map<number, Set<string>>()
  const actualOrdersByDate = new Map<string, number>()
  const seenOrders = new Set<number>()

  const activityFor = (customerId: number, date: string) => {
    const customerHistory = history.get(customerId) ?? new Map<string, Map<number, number>>()
    const activity = customerHistory.get(date) ?? new Map<number, number>()
    customerHistory.set(date, activity)
    history.set(customerId, customerHistory)
    return activity
  }
  for (const row of ordersResult.results) {
    const dates = actualOrderDates.get(row.customer_id) ?? new Set<string>()
    dates.add(row.order_date)
    actualOrderDates.set(row.customer_id, dates)
    if (!seenOrders.has(row.id)) {
      actualOrdersByDate.set(row.order_date, (actualOrdersByDate.get(row.order_date) ?? 0) + 1)
      seenOrders.add(row.id)
    }
    if (row.product_id !== null && row.quantity !== null && row.size_kg !== null) {
      if (CYLINDER_SIZES.includes(row.size_kg)) {
        const activity = activityFor(row.customer_id, row.order_date)
        activity.set(row.size_kg, (activity.get(row.size_kg) ?? 0) + row.quantity)
      }
    } else {
      for (const [size, quantity] of [[12, row.qty_12kg], [17, row.qty_17kg]] as const) {
        if (quantity > 0 && productsResult.results.some((product) =>
          product.gas_type === 'LPG' && product.size_kg === size
        )) {
          const activity = activityFor(row.customer_id, row.order_date)
          activity.set(size, (activity.get(size) ?? 0) + quantity)
        }
      }
    }
  }

  const chatActivity = new Map<number, Map<string, Set<number>>>()
  for (const message of messagesResult.results) {
    for (const [phone, sizes] of extractOrderSignals(message.body)) {
      const customerId = customerByPhone.get(phone)
      if (customerId === undefined) continue
      const dates = chatActivity.get(customerId) ?? new Map<string, Set<number>>()
      const date = message.sent_at.slice(0, 10)
      const dateSizes = dates.get(date) ?? new Set<number>()
      for (const size of sizes) dateSizes.add(size)
      dates.set(date, dateSizes)
      chatActivity.set(customerId, dates)
    }
  }
  let totalChatSignals = 0
  const chatSignalsByDate = new Map<string, Set<number>>()
  for (const [customerId, dates] of chatActivity) {
    totalChatSignals += dates.size
    for (const [date, sizes] of dates) {
      if (actualOrderDates.get(customerId)?.has(date)) continue
      const customers = chatSignalsByDate.get(date) ?? new Set<number>()
      customers.add(customerId)
      chatSignalsByDate.set(date, customers)
      const activity = activityFor(customerId, date)
      for (const size of sizes) activity.set(size, Math.max(1, activity.get(size) ?? 0))
    }
  }

  const forecast = Object.fromEntries(['today', 'tomorrow', 'this_week', 'next_week'].map((key) => [
    key,
    {
      orders: 0,
      cylinders: 0,
      sizes: Object.fromEntries(CYLINDER_SIZES.map((size) => [String(size), 0])),
      customers: [],
    },
  ])) as Record<string, {
    orders: number
    cylinders: number
    sizes: Record<string, number>
    customers: object[]
  }>
  let repeatCustomers = 0
  let oneTimeCustomers = 0
  let dormantCustomers = 0
  for (const [customerId, customerHistory] of history) {
    const dates = [...customerHistory.keys()].sort()
    if (dates.length >= 2) repeatCustomers += 1
    if (dates.length === 1) oneTimeCustomers += 1
    const lastDate = dates.at(-1)
    if (lastDate && daysBetween(lastDate, today) >= 30) dormantCustomers += 1
    if (dates.length < 2) continue
    const gaps = dates.slice(1).map((date, index) => daysBetween(dates[index], date)).filter((gap) => gap > 0)
    if (!gaps.length) continue
    const interval = Math.max(1, Math.round(median(gaps)))
    let due = addDays(dates.at(-1)!, interval)
    while (due < today) due = addDays(due, interval)
    if (due > addDays(nextWeekStart, 6)) continue
    const predictionKeys: string[] = []
    if (due === today) predictionKeys.push('today')
    else if (due === addDays(today, 1)) predictionKeys.push('tomorrow')
    if (due >= weekStart && due <= addDays(weekStart, 6)) predictionKeys.push('this_week')
    if (due >= nextWeekStart && due <= addDays(nextWeekStart, 6)) predictionKeys.push('next_week')
    const basket = customerHistory.get(lastDate!)!
    const cylinders = [...basket.values()].reduce((sum, quantity) => sum + quantity, 0)
    const customer = customerById.get(customerId)
    if (!customer) continue
    for (const key of predictionKeys) {
      const period = forecast[key]
      period.orders += 1
      period.cylinders += cylinders
      for (const [size, quantity] of basket) period.sizes[String(size)] += quantity
      period.customers.push({
        customer_id: customer.id,
        name: customer.name,
        phone: customer.phone,
        expected_date: due,
        last_activity: lastDate,
        interval_days: interval,
        activity_count: dates.length,
        activity_source: actualOrderDates.get(customerId)?.has(lastDate!) ? 'Recorded order' : 'Chat activity',
        cylinders,
        sizes: Object.fromEntries(basket),
      })
    }
  }

  const dailyActivity = Array.from({ length: 14 }, (_, index) => {
    const date = addDays(today, index - 13)
    return {
      date,
      chat_signals: chatSignalsByDate.get(date)?.size ?? 0,
      orders: actualOrdersByDate.get(date) ?? 0,
    }
  })
  return json({
    orders_today: actualOrdersByDate.get(today) ?? 0,
    customers: customersResult.results.length,
    repeat_customers: repeatCustomers,
    chat_signals: totalChatSignals,
    dormant_customers: dormantCustomers,
    one_time_customers: oneTimeCustomers,
    forecast,
    daily_activity: dailyActivity,
  })
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url)
  const route = url.pathname.replace(/\/+$/, '') || '/'
  try {
    if (route === '/api/health') {
      return request.method === 'GET' ? json({ status: 'ok' }) : error('Method not allowed', 405)
    }
    if (route === '/api/products') {
      if (request.method === 'GET') return await listProducts(env)
      if (request.method === 'POST') return await createProduct(request, env)
      return error('Method not allowed', 405)
    }
    if (route === '/api/customers') {
      if (request.method === 'GET') return await listCustomers(env)
      if (request.method === 'POST') return await createCustomer(request, env)
      return error('Method not allowed', 405)
    }
    if (route === '/api/orders') {
      if (request.method === 'GET') return await listOrders(request, env)
      if (request.method === 'POST') return await createOrder(request, env)
      return error('Method not allowed', 405)
    }
    if (route === '/api/dashboard') {
      return request.method === 'GET' ? await dashboard(env) : error('Method not allowed', 405)
    }
    if (route.startsWith('/api/')) return error('Not found', 404)
    return error('Method not allowed', 405)
  } catch (cause) {
    console.error('Cloudflare API request failed', cause)
    return error('The request could not be completed', 500)
  }
}
