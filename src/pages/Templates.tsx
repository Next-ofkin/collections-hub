import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'
import { Toast, useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'

interface Template {
  id: string
  name: string
  type: 'SMS' | 'Email'
  category: string
  subject: string | null
  content: string
  is_default: boolean
  created_by: string | null
  created_at: string
  updated_at: string
}

interface UserProfile {
  id: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

const categoryOptions = [
  { value: 'first_reminder', label: 'First Reminder' },
  { value: 'second_reminder', label: 'Second Reminder' },
  { value: 'final_reminder', label: 'Final Reminder' },
  { value: 'payment_received', label: 'Payment Received' },
  { value: 'custom', label: 'Custom' },
]

const getCategoryLabel = (category: string): string => {
  const found = categoryOptions.find(c => c.value === category)
  return found ? found.label : category
}

const availableVariables = [
  { key: 'customer_name', description: 'Customer full name', sample: 'John Doe' },
  { key: 'account_number', description: 'Loan account number', sample: 'ACC-001' },
  { key: 'loan_amount', description: 'Original loan amount', sample: '500,000' },
  { key: 'outstanding_balance', description: 'Current balance owed', sample: '450,000' },
  { key: 'due_date', description: 'Payment due date', sample: '15 January 2025' },
  { key: 'phone_number', description: 'Customer phone', sample: '08012345678' },
  { key: 'email', description: 'Customer email', sample: 'john@example.com' },
]

export default function Templates() {
  const navigate = useNavigate()
  const toast = useToast()
  const { confirm, ConfirmDialog } = useConfirm()
  const [user, setUser] = useState<UserProfile | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  
  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showPreviewModal, setShowPreviewModal] = useState(false)
  
  // Template states
  const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null)
  const [previewVariables, setPreviewVariables] = useState<Record<string, string>>({})
  const [previewContent, setPreviewContent] = useState('')
  
  const [newTemplate, setNewTemplate] = useState({
    name: '',
    type: 'SMS' as 'SMS' | 'Email',
    category: 'custom',
    subject: '',
    content: '',
    is_default: false,
  })
  
  const [editTemplate, setEditTemplate] = useState<Template | null>(null)
  
  // Filter state
  const [filterType, setFilterType] = useState<'all' | 'SMS' | 'Email'>('all')

  useEffect(() => {
    const fetchData = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      
      if (!session) {
        navigate('/login')
        return
      }

      // Get user role
      const { data: userData } = await supabase
        .from('users')
        .select('id, role')
        .eq('id', session.user.id)
        .single()

      if (userData) {
        setUser(userData)
        
        // Only Developers and Admins can access
        if (userData.role === 'Viewer') {
          navigate('/dashboard')
          return
        }
      }

      // Fetch templates
      await loadTemplates()
      setLoading(false)
    }

    fetchData()
  }, [navigate])

  const loadTemplates = async () => {
    const { data, error } = await supabase
      .from('message_templates')
      .select('*')
      .order('type')
      .order('category')
      .order('name')

    if (error) {
      toast.error('Failed to load templates')
      console.error(error)
    } else {
      setTemplates(data || [])
    }
  }

  const extractVariables = (content: string): string[] => {
    const variablePattern = /\{(\w+)\}/g
    const matches = content.match(variablePattern) || []
    return [...new Set(matches.map(match => match.slice(1, -1)))]
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)

    if (!newTemplate.name.trim() || !newTemplate.content.trim()) {
      toast.error('Name and content are required')
      setSaving(false)
      return
    }

    if (newTemplate.type === 'Email' && !newTemplate.subject.trim()) {
      toast.error('Email subject is required')
      setSaving(false)
      return
    }

    // If setting as default, first unset other defaults for this type/category
    if (newTemplate.is_default) {
      await supabase
        .from('message_templates')
        .update({ is_default: false })
        .eq('type', newTemplate.type)
        .eq('category', newTemplate.category)
    }
    
    const { error: insertError } = await supabase
      .from('message_templates')
      .insert({
        name: newTemplate.name,
        type: newTemplate.type,
        category: newTemplate.category,
        subject: newTemplate.type === 'Email' ? newTemplate.subject : null,
        content: newTemplate.content,
        is_default: newTemplate.is_default,
        created_by: user?.id,
      })

    if (insertError) {
      toast.error('Failed to create template: ' + insertError.message)
      setSaving(false)
      return
    }

    await loadTemplates()

    // Reset form
    setNewTemplate({
      name: '',
      type: 'SMS',
      category: 'custom',
      subject: '',
      content: '',
      is_default: false,
    })
    setShowCreateModal(false)
    toast.success(`Template "${newTemplate.name}" created successfully!`)
    setSaving(false)

    // Log activity
    await supabase.from('logs').insert({
      event_type: 'TEMPLATE_CREATED',
      user_id: user?.id,
      details: { template_name: newTemplate.name, type: newTemplate.type },
    })
  }

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTemplate) return

    setSaving(true)

    if (editTemplate.type === 'Email' && !editTemplate.subject?.trim()) {
      toast.error('Email subject is required')
      setSaving(false)
      return
    }

    // If setting as default, first unset other defaults for this type/category
    if (editTemplate.is_default) {
      await supabase
        .from('message_templates')
        .update({ is_default: false })
        .eq('type', editTemplate.type)
        .eq('category', editTemplate.category)
        .neq('id', editTemplate.id)
    }
    
    const { error: updateError } = await supabase
      .from('message_templates')
      .update({
        name: editTemplate.name,
        type: editTemplate.type,
        category: editTemplate.category,
        subject: editTemplate.type === 'Email' ? editTemplate.subject : null,
        content: editTemplate.content,
        is_default: editTemplate.is_default,
        updated_at: new Date().toISOString()
      })
      .eq('id', editTemplate.id)

    if (updateError) {
      toast.error('Failed to update template: ' + updateError.message)
      setSaving(false)
      return
    }

    await loadTemplates()

    const templateName = editTemplate.name
    setEditTemplate(null)
    setShowEditModal(false)
    toast.success(`Template "${templateName}" updated successfully!`)
    setSaving(false)

    // Log activity
    await supabase.from('logs').insert({
      event_type: 'TEMPLATE_UPDATED',
      user_id: user?.id,
      details: { template_name: editTemplate.name, type: editTemplate.type },
    })
  }

  const handleDelete = async (template: Template) => {
    const confirmed = await confirm({
      title: 'Delete Template',
      message: `Are you sure you want to delete "${template.name}"? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger',
    })

    if (!confirmed) return

    const { error } = await supabase
      .from('message_templates')
      .delete()
      .eq('id', template.id)

    if (error) {
      toast.error('Failed to delete template: ' + error.message)
      return
    }

    setTemplates(prev => prev.filter(t => t.id !== template.id))
    toast.success(`Template "${template.name}" deleted successfully!`)

    // Log activity
    await supabase.from('logs').insert({
      event_type: 'TEMPLATE_DELETED',
      user_id: user?.id,
      details: { template_name: template.name, type: template.type },
    })
  }

  const handleSetDefault = async (template: Template) => {
    // First, unset all defaults for this type and category
    await supabase
      .from('message_templates')
      .update({ is_default: false })
      .eq('type', template.type)
      .eq('category', template.category)

    // Then set this one as default
    const { error } = await supabase
      .from('message_templates')
      .update({ is_default: true })
      .eq('id', template.id)

    if (error) {
      toast.error('Failed to set default: ' + error.message)
    } else {
      toast.success(`"${template.name}" is now the default for ${getCategoryLabel(template.category)}`)
      await loadTemplates()
    }
  }

  const handlePreview = (template: Template) => {
    setPreviewTemplate(template)
    
    // Initialize variables with sample values
    const initialVariables: Record<string, string> = {}
    const detectedVars = extractVariables(template.content)
    
    detectedVars.forEach(variable => {
      const found = availableVariables.find(v => v.key === variable)
      initialVariables[variable] = found ? found.sample : '[Sample Value]'
    })
    
    setPreviewVariables(initialVariables)
    updatePreviewContent(template.content, initialVariables)
    setShowPreviewModal(true)
  }

  const updatePreviewContent = (content: string, variables: Record<string, string>) => {
    let preview = content
    Object.entries(variables).forEach(([key, value]) => {
      preview = preview.replace(new RegExp(`\\{${key}\\}`, 'g'), value)
    })
    setPreviewContent(preview)
  }

  const handlePreviewVariableChange = (variable: string, value: string) => {
    const updatedVariables = { ...previewVariables, [variable]: value }
    setPreviewVariables(updatedVariables)
    
    if (previewTemplate) {
      updatePreviewContent(previewTemplate.content, updatedVariables)
    }
  }

  const insertVariable = (variable: string, target: 'new' | 'edit') => {
    if (target === 'new') {
      setNewTemplate(prev => ({
        ...prev,
        content: prev.content + `{${variable}}`
      }))
    } else if (editTemplate) {
      setEditTemplate({
        ...editTemplate,
        content: editTemplate.content + `{${variable}}`
      })
    }
  }

  const formatDateTime = (dateString: string) => {
    return new Date(dateString).toLocaleString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const canEdit = user?.role === 'Developer' || user?.role === 'Admin'
  const canDelete = user?.role === 'Developer'

  const filteredTemplates = templates.filter(t => 
    filterType === 'all' || t.type === filterType
  )

  const smsTemplates = filteredTemplates.filter(t => t.type === 'SMS')
  const emailTemplates = filteredTemplates.filter(t => t.type === 'Email')

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Toast Notifications */}
      <Toast toasts={toast.toasts} removeToast={toast.removeToast} />
      
      {/* Confirm Dialog */}
      {ConfirmDialog}

      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => navigate('/dashboard')} 
              className="text-gray-600 hover:text-gray-800"
            >
              ← Dashboard
            </button>
            <h1 className="text-xl font-bold text-blue-600">📝 Message Templates</h1>
          </div>
          {canEdit && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
            >
              + New Template
            </button>
          )}
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* Available Variables Info */}
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
          <h3 className="font-medium text-blue-800 mb-2">📌 Available Placeholders</h3>
          <p className="text-sm text-blue-700 mb-3">Use these in your templates. They will be replaced with actual customer data when sending.</p>
          <div className="flex flex-wrap gap-2">
            {availableVariables.map(v => (
              <span 
                key={v.key}
                className="bg-white px-3 py-1 rounded-full text-sm text-blue-700 border border-blue-200 cursor-help"
                title={v.description}
              >
                {`{${v.key}}`}
              </span>
            ))}
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="mb-6 flex gap-2">
          <button
            onClick={() => setFilterType('all')}
            className={`px-4 py-2 rounded-lg transition font-medium ${
              filterType === 'all' 
                ? 'bg-blue-600 text-white' 
                : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
            }`}
          >
            All ({templates.length})
          </button>
          <button
            onClick={() => setFilterType('SMS')}
            className={`px-4 py-2 rounded-lg transition font-medium ${
              filterType === 'SMS' 
                ? 'bg-green-600 text-white' 
                : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
            }`}
          >
            📱 SMS ({templates.filter(t => t.type === 'SMS').length})
          </button>
          <button
            onClick={() => setFilterType('Email')}
            className={`px-4 py-2 rounded-lg transition font-medium ${
              filterType === 'Email' 
                ? 'bg-purple-600 text-white' 
                : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
            }`}
          >
            ✉️ Email ({templates.filter(t => t.type === 'Email').length})
          </button>
        </div>

        {templates.length === 0 ? (
          <div className="bg-white rounded-lg shadow p-8 text-center">
            <div className="text-gray-400 text-6xl mb-4">📝</div>
            <h3 className="text-lg font-semibold text-gray-800 mb-2">No templates yet</h3>
            <p className="text-gray-500 mb-4">Create your first message template to get started</p>
            {canEdit && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition"
              >
                Create First Template
              </button>
            )}
          </div>
        ) : (
          <>
            {/* SMS Templates Section */}
            {(filterType === 'all' || filterType === 'SMS') && smsTemplates.length > 0 && (
              <div className="mb-8">
                <h2 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
                  📱 SMS Templates
                  <span className="bg-green-100 text-green-800 text-sm px-2 py-1 rounded-full">
                    {smsTemplates.length}
                  </span>
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {smsTemplates.map((template) => (
                    <TemplateCard
                      key={template.id}
                      template={template}
                      onPreview={handlePreview}
                      onEdit={(t) => { setEditTemplate(t); setShowEditModal(true); }}
                      onDelete={handleDelete}
                      onSetDefault={handleSetDefault}
                      canEdit={canEdit}
                      canDelete={canDelete}
                      formatDateTime={formatDateTime}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Email Templates Section */}
            {(filterType === 'all' || filterType === 'Email') && emailTemplates.length > 0 && (
              <div className="mb-8">
                <h2 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
                  ✉️ Email Templates
                  <span className="bg-purple-100 text-purple-800 text-sm px-2 py-1 rounded-full">
                    {emailTemplates.length}
                  </span>
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {emailTemplates.map((template) => (
                    <TemplateCard
                      key={template.id}
                      template={template}
                      onPreview={handlePreview}
                      onEdit={(t) => { setEditTemplate(t); setShowEditModal(true); }}
                      onDelete={handleDelete}
                      onSetDefault={handleSetDefault}
                      canEdit={canEdit}
                      canDelete={canDelete}
                      formatDateTime={formatDateTime}
                    />
                  ))}
                </div>
              </div>
            )}

            {filteredTemplates.length === 0 && (
              <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
                No {filterType} templates found.
              </div>
            )}
          </>
        )}
      </main>

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-gray-800">Create New Template</h2>
                <button
                  onClick={() => setShowCreateModal(false)}
                  className="text-gray-500 hover:text-gray-700 text-xl"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Template Name *
                    </label>
                    <input
                      type="text"
                      value={newTemplate.name}
                      onChange={(e) => setNewTemplate({...newTemplate, name: e.target.value})}
                      required
                      placeholder="e.g., Friendly First Reminder"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Type *</label>
                    <select
                      value={newTemplate.type}
                      onChange={(e) => setNewTemplate({...newTemplate, type: e.target.value as 'SMS' | 'Email'})}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    >
                      <option value="SMS">📱 SMS</option>
                      <option value="Email">✉️ Email</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Category *</label>
                    <select
                      value={newTemplate.category}
                      onChange={(e) => setNewTemplate({...newTemplate, category: e.target.value})}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    >
                      {categoryOptions.map(cat => (
                        <option key={cat.value} value={cat.value}>{cat.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center pt-6">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newTemplate.is_default}
                        onChange={(e) => setNewTemplate({...newTemplate, is_default: e.target.checked})}
                        className="w-4 h-4 text-blue-600 rounded"
                      />
                      <span className="text-sm text-gray-700">Set as default for this category</span>
                    </label>
                  </div>
                </div>

                {newTemplate.type === 'Email' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Email Subject *
                    </label>
                    <input
                      type="text"
                      value={newTemplate.subject}
                      onChange={(e) => setNewTemplate({...newTemplate, subject: e.target.value})}
                      placeholder="e.g., Loan Payment Reminder - NOLT Finance"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Message Content *
                  </label>
                  <div className="mb-2">
                    <span className="text-xs text-gray-500 mr-2">Insert variable:</span>
                    {availableVariables.map(v => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => insertVariable(v.key, 'new')}
                        className="bg-blue-50 text-blue-700 px-2 py-1 rounded text-xs hover:bg-blue-100 transition mr-1 mb-1"
                        title={v.description}
                      >
                        + {v.key}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={newTemplate.content}
                    onChange={(e) => setNewTemplate({...newTemplate, content: e.target.value})}
                    required
                    rows={newTemplate.type === 'Email' ? 10 : 4}
                    placeholder={newTemplate.type === 'Email' 
                      ? '<div style="font-family: Arial;">Dear {customer_name}...</div>' 
                      : 'Dear {customer_name}, your loan payment of NGN {outstanding_balance} is due on {due_date}...'}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none font-mono text-sm"
                  />
                  {newTemplate.type === 'SMS' && (
                    <p className="text-xs text-gray-500 mt-1">
                      Characters: {newTemplate.content.length} / 160
                      {newTemplate.content.length > 160 && (
                        <span className="text-orange-600">
                          {' '}(Will be sent as {Math.ceil(newTemplate.content.length / 153)} SMS)
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {/* Detected Variables */}
                <div className="bg-gray-50 rounded-lg p-4">
                  <h4 className="text-sm font-medium text-gray-700 mb-2">Detected Variables:</h4>
                  <div className="flex flex-wrap gap-2">
                    {extractVariables(newTemplate.content).map((variable) => (
                      <span key={variable} className="px-3 py-1 bg-blue-100 text-blue-700 text-sm rounded-full">
                        {variable}
                      </span>
                    ))}
                    {extractVariables(newTemplate.content).length === 0 && (
                      <span className="text-gray-400 text-sm">No variables detected yet</span>
                    )}
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                  >
                    {saving ? 'Creating...' : 'Create Template'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && editTemplate && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-gray-800">Edit Template</h2>
                <button
                  onClick={() => setShowEditModal(false)}
                  className="text-gray-500 hover:text-gray-700 text-xl"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleEditSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Template Name *
                    </label>
                    <input
                      type="text"
                      value={editTemplate.name}
                      onChange={(e) => setEditTemplate({...editTemplate, name: e.target.value})}
                      required
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Type *</label>
                    <select
                      value={editTemplate.type}
                      onChange={(e) => setEditTemplate({...editTemplate, type: e.target.value as 'SMS' | 'Email'})}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    >
                      <option value="SMS">📱 SMS</option>
                      <option value="Email">✉️ Email</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Category *</label>
                    <select
                      value={editTemplate.category}
                      onChange={(e) => setEditTemplate({...editTemplate, category: e.target.value})}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    >
                      {categoryOptions.map(cat => (
                        <option key={cat.value} value={cat.value}>{cat.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center pt-6">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editTemplate.is_default}
                        onChange={(e) => setEditTemplate({...editTemplate, is_default: e.target.checked})}
                        className="w-4 h-4 text-blue-600 rounded"
                      />
                      <span className="text-sm text-gray-700">Set as default for this category</span>
                    </label>
                  </div>
                </div>

                {editTemplate.type === 'Email' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Email Subject *
                    </label>
                    <input
                      type="text"
                      value={editTemplate.subject || ''}
                      onChange={(e) => setEditTemplate({...editTemplate, subject: e.target.value})}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Message Content *
                  </label>
                  <div className="mb-2">
                    <span className="text-xs text-gray-500 mr-2">Insert variable:</span>
                    {availableVariables.map(v => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => insertVariable(v.key, 'edit')}
                        className="bg-blue-50 text-blue-700 px-2 py-1 rounded text-xs hover:bg-blue-100 transition mr-1 mb-1"
                        title={v.description}
                      >
                        + {v.key}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={editTemplate.content}
                    onChange={(e) => setEditTemplate({...editTemplate, content: e.target.value})}
                    required
                    rows={editTemplate.type === 'Email' ? 10 : 4}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none font-mono text-sm"
                  />
                  {editTemplate.type === 'SMS' && (
                    <p className="text-xs text-gray-500 mt-1">
                      Characters: {editTemplate.content.length} / 160
                      {editTemplate.content.length > 160 && (
                        <span className="text-orange-600">
                          {' '}(Will be sent as {Math.ceil(editTemplate.content.length / 153)} SMS)
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {/* Detected Variables */}
                <div className="bg-gray-50 rounded-lg p-4">
                  <h4 className="text-sm font-medium text-gray-700 mb-2">Detected Variables:</h4>
                  <div className="flex flex-wrap gap-2">
                    {extractVariables(editTemplate.content).map((variable) => (
                      <span key={variable} className="px-3 py-1 bg-blue-100 text-blue-700 text-sm rounded-full">
                        {variable}
                      </span>
                    ))}
                    {extractVariables(editTemplate.content).length === 0 && (
                      <span className="text-gray-400 text-sm">No variables detected</span>
                    )}
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {showPreviewModal && previewTemplate && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h2 className="text-xl font-bold text-gray-800">{previewTemplate.name}</h2>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`px-2 py-1 text-xs rounded-full ${
                      previewTemplate.type === 'SMS' 
                        ? 'bg-green-100 text-green-800' 
                        : 'bg-purple-100 text-purple-800'
                    }`}>
                      {previewTemplate.type}
                    </span>
                    <span className="text-sm text-gray-500">
                      {getCategoryLabel(previewTemplate.category)}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setShowPreviewModal(false)}
                  className="text-gray-500 hover:text-gray-700 text-xl"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-6">
                {/* Variable Inputs */}
                {Object.keys(previewVariables).length > 0 && (
                  <div className="bg-gray-50 rounded-lg p-4">
                    <h3 className="text-sm font-medium text-gray-700 mb-3">
                      🧪 Test with different values:
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {Object.entries(previewVariables).map(([variable, value]) => (
                        <div key={variable}>
                          <label className="block text-xs font-medium text-gray-600 mb-1">
                            {variable}
                          </label>
                          <input
                            type="text"
                            value={value}
                            onChange={(e) => handlePreviewVariableChange(variable, e.target.value)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preview Display */}
                <div>
                  <h3 className="text-sm font-medium text-gray-700 mb-2">📱 Preview:</h3>
                  <div className={`rounded-lg p-4 border-2 ${
                    previewTemplate.type === 'SMS' 
                      ? 'bg-green-50 border-green-200' 
                      : 'bg-purple-50 border-purple-200'
                  }`}>
                    {previewTemplate.type === 'Email' && previewTemplate.subject && (
                      <div className="mb-3 pb-3 border-b border-gray-200">
                        <span className="text-xs text-gray-500">Subject:</span>
                        <p className="font-medium text-gray-800">{previewTemplate.subject}</p>
                      </div>
                    )}
                    
                    {previewTemplate.type === 'Email' ? (
                      <div 
                        className="prose prose-sm max-w-none"
                        dangerouslySetInnerHTML={{ __html: previewContent }}
                      />
                    ) : (
                      <p className="text-gray-800 whitespace-pre-wrap">{previewContent}</p>
                    )}
                    
                    {previewTemplate.type === 'SMS' && (
                      <div className="mt-3 pt-3 border-t border-gray-200 text-xs text-gray-500">
                        Characters: {previewContent.length} / 160
                        {previewContent.length > 160 && (
                          <span className="text-orange-600 ml-2">
                            ({Math.ceil(previewContent.length / 153)} SMS messages)
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Raw Template */}
                <div>
                  <h3 className="text-sm font-medium text-gray-700 mb-2">📝 Raw Template:</h3>
                  <div className="bg-gray-100 rounded-lg p-4 font-mono text-sm text-gray-600 overflow-x-auto">
                    {previewTemplate.content}
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <button
                    onClick={() => setShowPreviewModal(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                  >
                    Close
                  </button>
                  {canEdit && (
                    <button
                      onClick={() => {
                        setEditTemplate(previewTemplate)
                        setShowPreviewModal(false)
                        setShowEditModal(true)
                      }}
                      className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
                    >
                      ✏️ Edit Template
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Template Card Component
interface TemplateCardProps {
  template: Template
  onPreview: (template: Template) => void
  onEdit: (template: Template) => void
  onDelete: (template: Template) => void
  onSetDefault: (template: Template) => void
  canEdit: boolean
  canDelete: boolean
  formatDateTime: (date: string) => string
}

function TemplateCard({ 
  template, 
  onPreview, 
  onEdit, 
  onDelete, 
  onSetDefault,
  canEdit, 
  canDelete,
  formatDateTime 
}: TemplateCardProps) {
  return (
    <div className="bg-white rounded-lg shadow hover:shadow-lg transition">
      <div className="p-5">
        <div className="flex justify-between items-start mb-3">
          <div>
            <h3 className="font-semibold text-gray-800 flex items-center gap-2">
              {template.name}
              {template.is_default && (
                <span className="bg-green-100 text-green-800 text-xs px-2 py-0.5 rounded-full">
                  ⭐ Default
                </span>
              )}
            </h3>
            <div className="flex items-center gap-2 mt-1">
              <span className={`px-2 py-0.5 text-xs rounded-full ${
                template.type === 'SMS' 
                  ? 'bg-green-100 text-green-800' 
                  : 'bg-purple-100 text-purple-800'
              }`}>
                {template.type}
              </span>
              <span className="text-xs text-gray-500">
                {getCategoryLabel(template.category)}
              </span>
            </div>
          </div>
          <div className="text-xs text-gray-400">
            {formatDateTime(template.updated_at)}
          </div>
        </div>
        
        {template.type === 'Email' && template.subject && (
          <p className="text-sm text-gray-600 mb-2">
            <span className="text-gray-400">Subject:</span> {template.subject}
          </p>
        )}
        
        <div className="mb-4">
          <p className="text-sm text-gray-600 line-clamp-3 bg-gray-50 p-2 rounded">
            {template.content.replace(/<[^>]*>/g, '').substring(0, 120)}
            {template.content.length > 120 ? '...' : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onPreview(template)}
            className="flex-1 bg-blue-50 text-blue-600 px-3 py-2 rounded hover:bg-blue-100 transition text-sm font-medium"
          >
            👁️ Preview
          </button>
          {canEdit && (
            <>
              {!template.is_default && (
                <button
                  onClick={() => onSetDefault(template)}
                  className="bg-green-50 text-green-600 px-3 py-2 rounded hover:bg-green-100 transition text-sm"
                  title="Set as default"
                >
                  ⭐
                </button>
              )}
              <button
                onClick={() => onEdit(template)}
                className="bg-yellow-50 text-yellow-600 px-3 py-2 rounded hover:bg-yellow-100 transition text-sm"
                title="Edit"
              >
                ✏️
              </button>
              {canDelete && (
                <button
                  onClick={() => onDelete(template)}
                  className="bg-red-50 text-red-600 px-3 py-2 rounded hover:bg-red-100 transition text-sm"
                  title="Delete"
                >
                  🗑️
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}