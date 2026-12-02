import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity, Bell, Box, CalendarDays, ChevronDown, CircleHelp, Clock3, Flame,
  LayoutDashboard, Plus, Search, ShoppingBag, Users, WalletCards, X,
} from 'lucide-react'
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip,
  XAxis, YAxis,
} from 'recharts'
import './styles.css'

const API = import.meta.env.VITE_API_URL || '/api'
const dateLabel = (value, opts = { day: 'numeric', month: 'short' }) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', opts) : '—'
const localDateString = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

async function request(path, options) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    const detail = Array.isArray(error.detail)
      ? error.detail.map((issue) => issue.msg).join(', ')
      : error.detail
    throw new Error(detail || 'Could not save your changes')
  }
  return response.json()
}

function App() {
  const [page, setPage] = useState('Overview')
  const [dashboard, setDashboard] = useState(null)
  const [orders, setOrders] = useState([])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [modal, setModal] = useState(false)
  const [forecastDetails, setForecastDetails] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  const refresh = async () => {
    setLoading(true)
    setError('')
    try {
      const [d, o, c, p] = await Promise.all([
        request('/dashboard'), request('/orders'), request('/customers'), request('/products'),
      ])
      setDashboard(d); setOrders(o); setCustomers(c); setProducts(p)
    } catch (err) { setError(`${err.message}. Check that the API service is running.`) }
    finally { setLoading(false) }
  }
  useEffect(() => { refresh() }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  const filteredOrders = useMemo(() => orders.filter((o) => `${o.customer_name} ${o.note || ''}`.toLowerCase().includes(search.toLowerCase())), [orders, search])
  const filteredCustomers = useMemo(() => customers.filter((c) => `${c.name} ${c.phone || ''}`.toLowerCase().includes(search.toLowerCase())), [customers, search])

  const saveOrder = async (payload) => {
    await request('/orders', { method: 'POST', body: JSON.stringify(payload) })
    setModal(false); setNotice('Order added successfully'); await refresh()
  }
  const saveCustomer = async (payload) => {
    const customer = await request('/customers', { method: 'POST', body: JSON.stringify(payload) })
    await refresh()
    return customer
  }
  const nav = [
    { label: 'Overview', icon: LayoutDashboard }, { label: 'Orders', icon: ShoppingBag },
    { label: 'Customers', icon: Users }, { label: 'Products', icon: Box },
  ]

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#overview" onClick={() => setPage('Overview')}><span className="brand-icon"><Flame size={20} fill="currentColor" /></span><span>flame<span className="brand-dot">.</span><small>SALES INTELLIGENCE</small></span></a>
      <div className="agency-label">WORKSPACE</div>
      <button className="agency-switch"><span className="agency-avatar">GA</span><span className="agency-copy"><b>Gas Agency</b><small>Operations dashboard</small></span><ChevronDown size={15} /></button>
      <div className="nav-label">MENU</div>
      <nav>{nav.map(({ label, icon: Icon }) => <button key={label} data-nav={label} className={`nav-item ${page === label ? 'active' : ''}`} onClick={() => { setPage(label); setSearch('') }}><Icon size={17} /><span>{label}</span>{label === 'Orders' && orders.length > 0 && <em>{orders.length}</em>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><b>Need a hand?</b><p>Learn how forecasts are calculated.</p><button onClick={() => setNotice('Predictions use repeat customer chat activity and recorded orders. Chat entries may not represent completed orders.')}>View guide <span>↗</span></button></div><div className="profile"><span className="profile-avatar">AD</span><span><b>Agency Admin</b><small>Administrator</small></span><ChevronDown size={15} /></div></div>
    </aside>

    <main className="main-content">
      <header className="topbar"><div className="mobile-brand"><Flame size={19} fill="currentColor" /> flame<span>.</span></div><div className="crumb">Workspace <span>/</span> <b>{page}</b></div><div className="top-actions"><div className="today-pill"><CalendarDays size={15} /> {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div><button className="icon-button" aria-label="Notifications" onClick={() => setNotice('You’re all caught up')}><Bell size={17} /><i /></button><span className="top-avatar">AD</span></div></header>
      <section className="page-wrap">
        <div className="page-heading"><div><div className="eyebrow">CUSTOMER ORDER PLANNING</div><h1>{page === 'Overview' ? 'Upcoming orders' : page}</h1><p>{page === 'Overview' ? 'Order predictions based on customer activity and recorded orders.' : page === 'Orders' ? 'Track recorded cylinder orders in one place.' : page === 'Customers' ? 'Customer details and recent order activity.' : 'Cylinder types and sizes available for orders.'}</p></div><div className="heading-actions">{page === 'Overview' && <button className="subtle-button" onClick={refresh}><Activity size={15} /> Refresh</button>}{page !== 'Products' && <button className="primary-button" onClick={() => setModal(true)}><Plus size={16} /> Add order</button>}</div></div>
        {error && <div className="error-banner"><span>{error}</span><button onClick={refresh}>Retry</button></div>}
        {loading && !dashboard && <div className="loading-line"><i /> Connecting to your sales data…</div>}

        {page === 'Overview' && <Overview dashboard={dashboard} orders={orders} customers={customers} onAdd={() => setModal(true)} onShowForecast={(key, title) => setForecastDetails({ title, customers: dashboard?.forecast?.[key]?.customers || [] })} />}
        {page === 'Orders' && <OrdersPage orders={filteredOrders} search={search} setSearch={setSearch} onAdd={() => setModal(true)} />}
        {page === 'Customers' && <CustomersPage customers={filteredCustomers} search={search} setSearch={setSearch} />}
        {page === 'Products' && <ProductsPage products={products} />}
        <footer>Flame <span>•</span> Order planning for your agency <span className="footer-right">Predictions are estimates</span></footer>
      </section>
    </main>
    {modal && <OrderModal customers={customers} onClose={() => setModal(false)} onSave={saveOrder} onSaveCustomer={saveCustomer} products={products} />}
    {forecastDetails && <ForecastDetailsModal title={forecastDetails.title} customers={forecastDetails.customers} onClose={() => setForecastDetails(null)} />}
    {notice && <div className="toast"><span>✓</span>{notice}<button onClick={() => setNotice('')}><X size={15} /></button></div>}
  </div>
}

function Overview({ dashboard, orders, customers, onAdd, onShowForecast }) {
  if (!dashboard) return <div className="empty-state"><div className="empty-icon"><WalletCards size={25} /></div><h3>Your order forecast will show here</h3><p>Import customer activity or record orders to get started.</p></div>
  const data = dashboard.daily_activity || []
  const forecast = dashboard.forecast || {}
  const predictedSizes = Object.entries(forecast.this_week?.sizes || {})
    .filter(([, quantity]) => quantity > 0)
    .map(([size_kg, units]) => ({ size_kg, units, label: `${size_kg} kg` }))
  const forecastTiles = [
    { key: 'today', caption: 'Predicted today', icon: SunIcon, tone: 'orange' },
    { key: 'tomorrow', caption: 'Predicted tomorrow', icon: CalendarDays, tone: 'violet' },
    { key: 'this_week', caption: 'This week', icon: Clock3, tone: 'blue' },
    { key: 'next_week', caption: 'Next week', icon: CalendarDays, tone: 'green' },
  ]
  const noActivity = data.every((day) => !day.chat_signals && !day.orders)
  return <>
    <div className="stat-grid">
      <StatCard title="Customers" value={dashboard.customers} icon={Users} tone="orange" foot="Customer contacts found" />
      <StatCard title="Repeat customers" value={dashboard.repeat_customers} icon={Activity} tone="green" foot="More than one activity date" />
      <StatCard title="Chat order signals" value={dashboard.chat_signals} icon={ShoppingBag} tone="blue" foot="Customer and cylinder mentions" />
      <StatCard title="Orders recorded today" value={dashboard.orders_today} icon={CalendarDays} tone="violet" foot="Manually recorded orders" />
    </div>
    <div className="section-title-row"><div><h2>Predicted orders</h2><p>Estimates from repeating customer activity and recorded orders</p></div><span className="estimate-chip"><Activity size={13} /> ESTIMATE</span></div>
    <div className="forecast-grid">{forecastTiles.map(({ key, caption, icon: Icon, tone }) => {
      const f = forecast[key] || {}
      const sizes = Object.entries(f.sizes || {}).filter(([, count]) => count > 0).map(([size, count]) => `${size} kg × ${count}`).join(' · ')
      const orderCount = f.orders || 0
      const cylinderCount = f.cylinders || 0
      return <button type="button" className="forecast-card forecast-card-button" key={key} onClick={() => onShowForecast(key, caption)}>
        <div className="forecast-top"><span className={`forecast-icon ${tone}`}><Icon size={16} /></span><span className="forecast-label">{caption}</span></div>
        <strong>{orderCount}<small> {orderCount === 1 ? 'order' : 'orders'}</small></strong>
        <div className="forecast-bottom"><span>{cylinderCount} {cylinderCount === 1 ? 'cylinder' : 'cylinders'}</span><b>{sizes || 'No size estimate'}</b></div>
      </button>
    })}</div>
    <p className="forecast-disclaimer">Chat entries with a customer phone and supported cylinder size are treated as activity signals, not confirmed orders. Predictions are estimates, not guaranteed deliveries.</p>
    <div className="content-grid">
      <section className="panel chart-panel"><div className="panel-heading"><div><h2>Recent customer activity</h2><p>Chat signals and manually recorded orders · last 14 days</p></div><span className="legend"><i className="legend-revenue" /> Chat signals <i className="legend-profit" /> Orders</span></div>{noActivity ? <div className="chart-empty"><div className="chart-empty-mark"><Activity size={19} /></div><b>No recent customer activity</b><span>Recorded orders and chat signals will appear here.</span></div> : <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 10, right: 8, left: -14, bottom: 0 }}><CartesianGrid vertical={false} stroke="#edf0f2" strokeDasharray="4 5" /><XAxis dataKey="date" tickFormatter={(d) => dateLabel(d)} tickLine={false} axisLine={false} tick={{ fill: '#929aa4', fontSize: 11 }} dy={9} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#929aa4', fontSize: 11 }} /><Tooltip formatter={(v, name) => [v, name === 'chat_signals' ? 'Chat signals' : 'Recorded orders']} labelFormatter={(l) => dateLabel(l, { weekday: 'short', day: 'numeric', month: 'short' })} contentStyle={{ border: '1px solid #e8ebee', borderRadius: 10, boxShadow: '0 8px 24px #25324612' }} /><Area type="monotone" dataKey="chat_signals" stroke="#f47745" strokeWidth={2.3} fill="#f4774520" /><Area type="monotone" dataKey="orders" stroke="#56ad84" strokeWidth={2} fill="#56ad8420" /></AreaChart></ResponsiveContainer></div>}</section>
    <section className="panel cylinders-panel"><div className="panel-heading"><div><h2>Predicted cylinder sizes</h2><p>Expected units this week</p></div></div>{predictedSizes.length === 0 ? <div className="mix-empty"><div className="mix-illustration"><Box size={21} /></div><b>No cylinder sizes predicted</b><span>Predictions appear for repeat customers with enough history.</span></div> : <><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={predictedSizes} dataKey="units" nameKey="label" innerRadius={63} outerRadius={82} paddingAngle={4} stroke="none">{predictedSizes.map((_, i) => <Cell key={i} fill={['#f47745', '#5e78d1', '#57ae86', '#8d70c3'][i % 4]} />)}</Pie><Tooltip formatter={(v) => [`${v} cylinders`, 'Predicted']} /></PieChart></ResponsiveContainer><div className="donut-center"><b>{predictedSizes.reduce((sum, x) => sum + x.units, 0)}</b><span>cylinders</span></div></div><div className="mix-legend">{predictedSizes.map((item, i) => <div key={item.size_kg}><span><i style={{ background: ['#f47745', '#5e78d1', '#57ae86', '#8d70c3'][i % 4] }} />{item.label}</span><b>{item.units} <small>units</small></b></div>)}</div></>}</section>
    </div>
    <div className="section-title-row lower-title"><div><h2>Customer follow-up</h2><p>Customers who may need a check-in</p></div><button className="text-button" onClick={() => document.querySelector('[data-nav="Customers"]')?.click()}>View customers <span>→</span></button></div>
    <div className="follow-grid"><FollowCard icon={Clock3} tone="amber" label="No activity in 30+ days" count={dashboard.dormant_customers} hint="A friendly refill reminder may help." /><FollowCard icon={Users} tone="blue" label="One-time activity" count={dashboard.one_time_customers} hint="Invite them back for their next refill." /><div className="quick-add-card"><span className="quick-icon"><Plus size={18} /></span><div><b>Record a new order</b><p>Keep customer order history up to date.</p></div><button onClick={onAdd} aria-label="Add an order"><Plus size={17} /></button></div></div>
    <div className="section-title-row lower-title"><div><h2>Recent orders</h2><p>Your latest customer activity</p></div></div><OrderTable orders={orders.slice(0, 5)} compact />
  </>
}

function ForecastDetailsModal({ title, customers, onClose }) {
  const sortedCustomers = [...customers].sort((a, b) => a.expected_date.localeCompare(b.expected_date) || a.name.localeCompare(b.name))
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="modal forecast-details-modal" role="dialog" aria-modal="true" aria-labelledby="forecast-details-title">
      <div className="modal-head">
        <div>
          <div className="eyebrow">CUSTOMER ORDER PREDICTION</div>
          <h2 id="forecast-details-title">{title}</h2>
          <p>{sortedCustomers.length} predicted customer orders</p>
        </div>
        <button className="icon-button close-modal" aria-label="Close forecast details" onClick={onClose}><X size={18} /></button>
      </div>
      {sortedCustomers.length === 0
        ? <div className="forecast-details-empty">No customers are predicted for this period.</div>
        : <div className="forecast-customer-list">{sortedCustomers.map((customer) => {
          const sizes = Object.entries(customer.sizes).sort(([a], [b]) => Number(a) - Number(b))
          const name = customer.name === customer.phone || customer.name.toLowerCase() === 'mobile'
            ? 'Customer'
            : customer.name
          return <article className="forecast-customer-card" key={customer.customer_id}>
            <div className="forecast-customer-heading">
              <span className="customer-initial">{name.slice(0, 1).toUpperCase()}</span>
              <div><b>{name}</b><span>{customer.phone || 'No phone available'}</span></div>
              <span className="forecast-source">{customer.activity_source}</span>
            </div>
            <div className="forecast-customer-facts">
              <div><small>Expected date</small><b>{dateLabel(customer.expected_date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</b></div>
              <div><small>Last activity</small><b>{dateLabel(customer.last_activity, { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>
              <div><small>Typical interval</small><b>Every {customer.interval_days} days</b></div>
              <div><small>Activity dates used</small><b>{customer.activity_count}</b></div>
              <div><small>Predicted cylinders</small><b>{customer.cylinders}</b></div>
            </div>
            <div className="forecast-customer-sizes">{sizes.map(([size, quantity]) => <span key={size}>{size} kg × {quantity}</span>)}</div>
          </article>
        })}</div>}
      <p className="forecast-details-note">Predictions are estimates from chat activity or manually recorded orders, not confirmed deliveries.</p>
      <div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>Close</button></div>
    </section>
  </div>
}

function SunIcon({ size = 16 }) { return <span style={{ fontSize: size }}>☼</span> }
function StatCard({ title, value, icon: Icon, tone, foot }) { return <div className="stat-card"><div className="stat-top"><span>{title}</span><span className={`stat-icon ${tone}`}><Icon size={17} /></span></div><strong>{value}</strong><div className="stat-foot"><span className="stat-foot-dot" />{foot}</div></div> }
function FollowCard({ icon: Icon, tone, label, count, hint }) { return <div className="follow-card"><div className="follow-top"><span className={`follow-icon ${tone}`}><Icon size={16} /></span><b className={count ? 'count-live' : ''}>{count}</b></div><strong>{label}</strong><span>{hint}</span></div> }

function OrdersPage({ orders, search, setSearch, onAdd }) { return <section className="panel table-panel"><div className="table-toolbar"><div><h2>Order history</h2><p>{orders.length} orders in view</p></div><div className="table-tools"><label className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search orders" /></label><button className="primary-button small" onClick={onAdd}><Plus size={15} /> Add order</button></div></div><OrderTable orders={orders} /></section> }
function OrderTable({ orders, compact = false }) { return <div className="table-scroll"><table><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>GAS PRODUCTS</th><th>ORDER DATE</th><th>STATUS</th></tr></thead><tbody>{orders.map((o) => <tr key={o.id}><td><span className="order-id">#{String(o.id).padStart(4, '0')}</span></td><td><div className="customer-cell"><span className="customer-initial">{o.customer_name?.slice(0, 1).toUpperCase()}</span><b>{o.customer_name}</b></div></td><td><div className="cylinder-tags">{o.items.map((item) => <span key={item.product_id}>{item.quantity} × {item.label}</span>)}</div></td><td>{dateLabel(o.order_date, { day: 'numeric', month: 'short', year: 'numeric' })}</td><td><span className="status-badge">Recorded</span></td></tr>)}{orders.length === 0 && <tr><td colSpan="5"><div className="table-empty"><span className="empty-icon"><ShoppingBag size={20} /></span><b>{compact ? 'No orders recorded yet' : 'No orders match your search'}</b><small>{compact ? 'Add an order to begin recording order history.' : 'Try a different name or clear your search.'}</small></div></td></tr>}</tbody></table></div> }

function CustomersPage({ customers, search, setSearch }) { return <section className="panel table-panel"><div className="table-toolbar"><div><h2>Customer book</h2><p>{customers.length} customers</p></div><label className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers" /></label></div><div className="table-scroll"><table><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>LAST ACTIVITY</th><th>CHAT SIGNALS</th><th>ORDERS RECORDED</th><th>SEGMENT</th></tr></thead><tbody>{customers.map((c) => <tr key={c.id}><td><div className="customer-cell"><span className="customer-initial">{c.name.slice(0, 1).toUpperCase()}</span><b>{c.name}</b></div></td><td>{c.phone || '—'}</td><td>{dateLabel(c.last_chat_activity || c.last_order_date, { day: 'numeric', month: 'short', year: 'numeric' })}</td><td>{c.chat_signals}</td><td>{c.order_count}</td><td><span className={`segment-badge ${c.segment.toLowerCase()}`}>{c.segment}</span></td></tr>)}{customers.length === 0 && <tr><td colSpan="6"><div className="table-empty"><span className="empty-icon"><Users size={20} /></span><b>No customers yet</b><small>Customers are added from chat order signals or while recording an order.</small></div></td></tr>}</tbody></table></div></section> }

function ProductsPage({ products }) {
  const [gasType, setGasType] = useState('')
  const gasTypes = [...new Set(products.map((product) => product.gas_type))]
  const visibleProducts = products.filter((product) => !gasType || product.gas_type === gasType)

  return <>
    <label className="form-field">Gas type
      <select className="select-field" value={gasType} onChange={(event) => setGasType(event.target.value)}>
        <option value="">All gas types</option>
        {gasTypes.map((type) => <option key={type} value={type}>{type}</option>)}
      </select>
    </label>
    <div className="product-grid">{visibleProducts.map((p) => <div className="panel product-card" key={p.id}>
      <div className="product-head">
        <span className={`product-icon product-${p.size_kg}`}><Box size={20} /></span>
        <span className="product-size"><b>{p.gas_type} · {p.size_kg} kg</b><small>Available cylinder</small></span>
      </div>
    </div>)}</div>
  </>
}

function OrderModal({ customers, onClose, onSave, onSaveCustomer, products }) {
  const [customerId, setCustomerId] = useState('')
  const [newCustomer, setNewCustomer] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [date, setDate] = useState(localDateString())
  const [qty, setQty] = useState({})
  const [gasType, setGasType] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gasTypes = [...new Set(products.map((product) => product.gas_type))]
  const selectedGasType = gasType || gasTypes[0] || ''
  const visibleProducts = products.filter((product) => product.gas_type === selectedGasType)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      let id = Number(customerId)
      const items = products
        .filter((product) => Number(qty[product.id]) > 0)
        .map((product) => ({ product_id: product.id, quantity: Number(qty[product.id]) }))
      if (!items.length) throw new Error('Add at least one cylinder')
      if (newCustomer) {
        if (!name.trim()) throw new Error('Enter the customer’s name')
        const customer = await onSaveCustomer({ name: name.trim(), phone: phone.trim() || null })
        id = customer.id
      }
      if (!id) throw new Error('Choose a customer or add a new one')
      await onSave({ customer_id: id, order_date: date, items, note: note || null })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="modal">
      <div className="modal-head">
        <div>
          <div className="eyebrow">ORDER ENTRY</div>
          <h2>Add a new order</h2>
          <p>Capture the refill details for your records.</p>
        </div>
        <button className="icon-button close-modal" onClick={onClose}><X size={18} /></button>
      </div>
      <form onSubmit={submit}>
        <div className="field-label-row">
          <label>{newCustomer ? 'New customer' : 'Customer'} <span>*</span></label>
          <button type="button" className="text-button" onClick={() => setNewCustomer(!newCustomer)}>
            {newCustomer ? 'Choose existing' : '+ Add new customer'}
          </button>
        </div>
        {newCustomer
          ? <div className="form-row">
            <label className="form-field">Full name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Asha Sharma" /></label>
            <label className="form-field">Phone number <small>Optional</small><input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" /></label>
          </div>
          : <select className="select-field" required value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            <option value="">Select a customer</option>
            {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ''}</option>)}
          </select>}
        <label className="form-field order-date-field">Order date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <div className="cylinder-form-title">
          <span>Gas type &amp; cylinder quantities</span>
          <small>Select one product type per order</small>
        </div>
        <select className="select-field" value={selectedGasType} onChange={(event) => { setGasType(event.target.value); setQty({}) }}>
          {gasTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        </select>
        <div className="qty-list">
          {visibleProducts.map((product) => <div className="qty-row" key={product.id}>
            <span className={`tiny-cylinder c${product.size_kg}`}><Box size={15} /></span>
            <b>{product.size_kg} kg</b>
            <div className="stepper">
              <button type="button" aria-label={`Remove one ${product.size_kg} kg cylinder`} onClick={() => setQty({ ...qty, [product.id]: Math.max(0, Number(qty[product.id] || 0) - 1) })}>−</button>
              <input type="number" min="0" step="1" value={qty[product.id] || 0} onChange={(event) => setQty({ ...qty, [product.id]: event.target.value })} />
              <button type="button" aria-label={`Add one ${product.size_kg} kg cylinder`} onClick={() => setQty({ ...qty, [product.id]: Number(qty[product.id] || 0) + 1 })}>+</button>
            </div>
          </div>)}
        </div>
        <label className="form-field note-field">Order note <small>Optional</small><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Delivery details, payment note…" /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="cancel-button" onClick={onClose}>Cancel</button>
          <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : <><Plus size={16} /> Save order</>}</button>
        </div>
      </form>
    </section>
  </div>
}

createRoot(document.getElementById('root')).render(<App />)
