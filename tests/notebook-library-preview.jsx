import React from 'react'
import { createRoot } from 'react-dom/client'
import { NotebookLibrary } from '../src/components/NotebookLibrary'
import '../src/index.css'

createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-5xl p-4 sm:p-8"><NotebookLibrary /></main>)
