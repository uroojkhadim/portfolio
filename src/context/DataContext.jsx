/**
 * DataContext — loads every public portfolio section from the CMS API.
 *
 * Static files remain defaults for successfully loaded but empty CMS sections.
 * Failed API requests are surfaced to visitors instead of being treated as
 * successful static content. The admin panel always reads the database directly.
 */
import { createContext, useContext, useEffect, useState, useCallback } from 'react'

import { webProjects } from '../data/projects'
import { mobileProjects as staticMobile } from '../data/mobileProjects'
import { skillCategories as staticSkills } from '../data/skills'
import { professionalExperiences } from '../data/experience'
import { educationData } from '../data/education'
import { personalInfo } from '../data/personal'
import { documents as staticDocuments } from '../data/cv'
import { fallbackServices } from '../data/services'

const DataContext = createContext(null)

const safeJsonFetch = async (url) => {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) {
      throw new Error(`${url} returned HTTP ${res.status}.`)
    }
    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('application/json')) {
      throw new Error(`${url} returned a non-JSON response.`)
    }
    const text = await res.text()
    return JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`${url} returned invalid JSON.`)
    }
    if (error instanceof TypeError) {
      throw new Error(`${url} could not be reached.`)
    }
    throw error
  }
}

const initialData = {
  webProjects,
  mobileProjects: staticMobile,
  apiSkillCategories: null,
  experience: professionalExperiences,
  education: [educationData],
  documents: Object.values(staticDocuments),
  certificates: [],
  services: fallbackServices,
  about: null,
  contact: null,
  settings: null,
  chatbotConfig: null,
  loaded: false,
  apiAvailable: false,
  apiErrors: [],
}

export function DataProvider({ children }) {
  const [data, setData] = useState(initialData)

  const fetchAll = useCallback(async () => {
    setData(prev => ({ ...prev, loaded: false, apiErrors: [] }))

    const [
      projectsRes,
      skillsRes,
      expRes,
      eduRes,
      docsRes,
      certsRes,
      servicesRes,
      aboutRes,
      contactRes,
      settingsRes,
      chatbotRes,
    ] = await Promise.allSettled([
      safeJsonFetch('/api/public/projects'),
      safeJsonFetch('/api/public/skills'),
      safeJsonFetch('/api/public/experience'),
      safeJsonFetch('/api/public/education'),
      safeJsonFetch('/api/public/documents'),
      safeJsonFetch('/api/public/certificates'),
      safeJsonFetch('/api/public/services'),
      safeJsonFetch('/api/public/about'),
      safeJsonFetch('/api/public/contact'),
      safeJsonFetch('/api/public/settings'),
      safeJsonFetch('/api/public/chatbot-config'),
    ])

    const value = (result) => (result.status === 'fulfilled' ? result.value : null)

    const projects = value(projectsRes)
    const skills = value(skillsRes)
    const experience = value(expRes)
    const education = value(eduRes)
    const documents = value(docsRes)
    const certificates = value(certsRes)
    const services = value(servicesRes)
    const about = value(aboutRes)
    const contact = value(contactRes)
    const settings = value(settingsRes)
    const chatbotConfig = value(chatbotRes)
    const apiErrors = [
      ['/api/public/projects', projectsRes],
      ['/api/public/skills', skillsRes],
      ['/api/public/experience', expRes],
      ['/api/public/education', eduRes],
      ['/api/public/documents', docsRes],
      ['/api/public/certificates', certsRes],
      ['/api/public/services', servicesRes],
      ['/api/public/about', aboutRes],
      ['/api/public/contact', contactRes],
      ['/api/public/settings', settingsRes],
      ['/api/public/chatbot-config', chatbotRes],
    ].flatMap(([url, result]) => (
      result.status === 'rejected'
        ? [`${url}: ${result.reason?.message || 'Request failed.'}`]
        : []
    ))

    setData(prev => ({
      ...prev,
      webProjects: projects?.web?.length ? projects.web : prev.webProjects,
      mobileProjects: projects?.mobile?.length ? projects.mobile : prev.mobileProjects,
      apiSkillCategories: skills?.length ? skills : null,
      experience: experience?.length ? experience : prev.experience,
      education: education?.length ? education : prev.education,
      documents: documents?.length ? documents : prev.documents,
      certificates: certificates ?? prev.certificates,
      services: services?.length ? services : prev.services,
      about: about && Object.keys(about).length ? about : null,
      contact: contact && Object.keys(contact).length ? contact : null,
      settings: settings && Object.keys(settings).length ? settings : null,
      chatbotConfig: chatbotConfig || null,
      loaded: true,
      apiAvailable: apiErrors.length === 0,
      apiErrors,
    }))
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  return (
    <DataContext.Provider value={{ ...data, reload: fetchAll }}>
      {children}
    </DataContext.Provider>
  )
}

export function usePortfolioData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('usePortfolioData must be used within DataProvider')
  return ctx
}
