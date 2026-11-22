import { PublicClientApplication, InteractionRequiredAuthError } from '@azure/msal-browser'

const clientId = import.meta.env.VITE_OUTLOOK_CLIENT_ID?.trim()
const tenantId = import.meta.env.VITE_OUTLOOK_TENANT_ID?.trim()
export const outlookConfigured = Boolean(clientId && tenantId)
const scopes = ['Mail.ReadWrite']
let instancePromise

export async function outlookClient() {
  if (!outlookConfigured) throw new Error('Configura VITE_OUTLOOK_CLIENT_ID y VITE_OUTLOOK_TENANT_ID para conectar Outlook.')
  if (!instancePromise) {
    instancePromise = (async () => {
      const client = new PublicClientApplication({
        auth: {
          clientId,
          authority: `https://login.microsoftonline.com/${tenantId}`,
          redirectUri: `${window.location.origin}/outlook-auth.html`,
        },
        cache: { cacheLocation: 'localStorage' },
      })
      await client.initialize()
      return client
    })().catch((error) => { instancePromise = undefined; throw error })
  }
  return instancePromise
}

export async function rememberedAccount() {
  if (!outlookConfigured) return null
  const client = await outlookClient()
  const account = client.getActiveAccount() || client.getAllAccounts()[0] || null
  if (account) client.setActiveAccount(account)
  return account
}

export async function connectOutlook() {
  const client = await outlookClient()
  const result = await client.loginPopup({ scopes, prompt: 'select_account' })
  client.setActiveAccount(result.account)
  return result.account
}

export async function disconnectOutlook(account) {
  const client = await outlookClient()
  // Borra la sesión local de esta app sin cerrar Outlook ni otras apps Microsoft.
  await client.clearCache({ account })
  client.setActiveAccount(null)
}

export async function accessToken(account, interactive = false) {
  const client = await outlookClient()
  try {
    return (await client.acquireTokenSilent({ scopes, account })).accessToken
  } catch (error) {
    if (!interactive || !(error instanceof InteractionRequiredAuthError)) throw error
    return (await client.acquireTokenPopup({ scopes, account })).accessToken
  }
}

export function authError(error) {
  if (error instanceof InteractionRequiredAuthError) return 'Microsoft necesita que renueves el acceso. Pulsa «Renovar acceso» y continúa con los pendientes.'
  if (error?.errorCode === 'user_cancelled') return 'Se canceló el inicio de sesión. Puedes volver a conectar Outlook.'
  if (error?.errorCode === 'popup_window_error') return 'Permite las ventanas emergentes de este sitio y vuelve a conectar Outlook.'
  return error.message || 'No se pudo conectar con Microsoft.'
}
