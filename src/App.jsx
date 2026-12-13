import { useEffect } from 'react'
import { ThemeProvider } from './context/ThemeContext'
import { NavigationProvider, useNavigation } from './context/NavigationContext'
import { DataProvider, usePortfolioData } from './context/DataContext'
import Navbar from './components/layout/Navbar'
import Footer from './components/layout/Footer'
import LoadingScreen from './components/ui/LoadingScreen'
import Hero from './components/sections/Hero'
import About from './components/sections/About'
import Skills from './components/sections/Skills'
import Services from './components/sections/Services'
import Experience from './components/sections/Experience'
import Projects from './components/sections/Projects'
import Education from './components/sections/Education'
import Certifications from './components/sections/Certifications'
import Roadmap from './components/sections/Roadmap'
import Resume from './components/sections/Resume'
import Contact from './components/sections/Contact'
import Chatbot from './components/chat/Chatbot'
import { navLinks } from './data/personal'
import { useSiteSettings } from './hooks/useSiteSettings'

const SECTION_IDS = navLinks.map((link) => link.id)

function SiteMeta() {
  useSiteSettings()
  return null
}

function PortfolioContent() {
  const { setActiveSection } = useNavigation()

  // Active section scroll spy
  useEffect(() => {
    let ticking = false

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollPosition = window.scrollY + 140

          for (let i = SECTION_IDS.length - 1; i >= 0; i--) {
            const section = document.getElementById(SECTION_IDS[i])
            if (section && section.offsetTop <= scrollPosition) {
              setActiveSection(SECTION_IDS[i])
              break
            }
          }
          ticking = false
        })
        ticking = true
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [setActiveSection])

  return (
    <main className="relative">
      <Hero />
      <About />
      <Skills />
      <Services />
      <Experience />
      <Projects />
      <Education />
      <Certifications />
      <Roadmap />
      <Resume />
      <Contact />
    </main>
  )
}

function PortfolioApp() {
  const { loaded, apiErrors, reload } = usePortfolioData()

  if (!loaded) return <LoadingScreen />

  if (apiErrors.length > 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-light px-4 text-slate-900 dark:bg-surface-dark dark:text-slate-100">
        <main className="glass-card w-full max-w-2xl p-6 sm:p-8" role="alert">
          <h1 className="font-display text-xl font-bold">Portfolio content is temporarily unavailable</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Required API requests failed. No fallback content was displayed. Please retry in a moment.
          </p>
          <ul className="mt-4 space-y-1 text-xs text-slate-500 dark:text-slate-400">
            {apiErrors.map(error => <li key={error}>{error}</li>)}
          </ul>
          <button
            type="button"
            onClick={reload}
            className="mt-6 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            Retry
          </button>
        </main>
      </div>
    )
  }

  return (
    <NavigationProvider>
      <div className="flex min-h-screen flex-col bg-surface-light text-slate-900 transition-colors duration-300 dark:bg-surface-dark dark:text-slate-100">
        <Navbar />
        <div className="flex-1">
          <PortfolioContent />
        </div>
        <Footer />
        <Chatbot />
      </div>
    </NavigationProvider>
  )
}

function App() {
  return (
    <ThemeProvider>
      <DataProvider>
        <SiteMeta />
        <PortfolioApp />
      </DataProvider>
    </ThemeProvider>
  )
}

export default App
