import type { DemoTrainerApi } from '../shared/api'

declare global {
  interface Window {
    demoTrainer: DemoTrainerApi
  }
}
