import {
  Activity,
  Bell,
  Blocks,
  BookOpen,
  Bot,
  Box,
  Bug,
  Calendar,
  ChartColumn,
  Cloud,
  Code,
  Cpu,
  Database,
  Factory,
  File,
  FileCode,
  FilePen,
  FileText,
  FlaskConical,
  Folder,
  FolderTree,
  GitBranch,
  GitCompare,
  GitPullRequest,
  Globe,
  GraduationCap,
  History,
  Image,
  Inbox,
  Kanban,
  Layers,
  LayoutDashboard,
  Lightbulb,
  Link,
  ListChecks,
  ListTodo,
  Lock,
  Mail,
  Map as MapIcon,
  MessageCircle,
  MessageSquareCode,
  Network,
  NotebookPen,
  Package,
  PenTool,
  Presentation,
  Puzzle,
  Quote,
  Rocket,
  Route,
  Search,
  Server,
  Settings,
  Shield,
  SquareTerminal,
  Star,
  Table,
  Tag,
  Timer,
  Users,
  Video,
  Workflow,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { isModuleIcon, moduleIconParts, type LUCIDE_MODULE_ICONS } from 'kehikot-module-protocol'

import { initialOf } from '../inbox.ts'
import { BRAND_MARKS } from './brand-marks.ts'

/** Every Lucide name the protocol lets a module count on, to its component. A test holds the two to each other. */
export const LUCIDE_DRAWN: Record<(typeof LUCIDE_MODULE_ICONS)[number], LucideIcon> = {
  activity: Activity,
  bell: Bell,
  blocks: Blocks,
  'book-open': BookOpen,
  bot: Bot,
  box: Box,
  bug: Bug,
  calendar: Calendar,
  'chart-column': ChartColumn,
  cloud: Cloud,
  code: Code,
  cpu: Cpu,
  database: Database,
  factory: Factory,
  file: File,
  'file-code': FileCode,
  'file-pen': FilePen,
  'file-text': FileText,
  'flask-conical': FlaskConical,
  folder: Folder,
  'folder-tree': FolderTree,
  'git-branch': GitBranch,
  'git-compare': GitCompare,
  'git-pull-request': GitPullRequest,
  globe: Globe,
  'graduation-cap': GraduationCap,
  history: History,
  image: Image,
  inbox: Inbox,
  kanban: Kanban,
  layers: Layers,
  'layout-dashboard': LayoutDashboard,
  lightbulb: Lightbulb,
  link: Link,
  'list-checks': ListChecks,
  'list-todo': ListTodo,
  lock: Lock,
  mail: Mail,
  map: MapIcon,
  'message-circle': MessageCircle,
  'message-square-code': MessageSquareCode,
  network: Network,
  'notebook-pen': NotebookPen,
  package: Package,
  'pen-tool': PenTool,
  presentation: Presentation,
  puzzle: Puzzle,
  quote: Quote,
  rocket: Rocket,
  route: Route,
  search: Search,
  server: Server,
  settings: Settings,
  shield: Shield,
  'square-terminal': SquareTerminal,
  star: Star,
  table: Table,
  tag: Tag,
  timer: Timer,
  users: Users,
  video: Video,
  workflow: Workflow,
  wrench: Wrench,
  zap: Zap,
}

/**
 * The icon of the module that says an item: a KEY (`MODULE_ICONS`), never a path or a URL, drawn in
 * `currentColor`. A key not known here, or none (a host before 2.112.0, the host's own lists), is
 * the first letter of its name. Always beside the name, so hidden from assistive technology.
 */
export function ModuleIcon({ icon, by }: { icon?: string; by: string }) {
  if (isModuleIcon(icon)) {
    const { set, name } = moduleIconParts(icon)
    if (set === 'lucide') {
      const Drawn = LUCIDE_DRAWN[name as keyof typeof LUCIDE_DRAWN]
      return <Drawn className="size-3.5 shrink-0" data-module-icon={icon} aria-hidden />
    }
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className="size-3.5 shrink-0" data-module-icon={icon} aria-hidden>
        <path d={BRAND_MARKS[name as keyof typeof BRAND_MARKS].path} />
      </svg>
    )
  }
  return (
    <span aria-hidden data-module-icon="letter" className="bg-muted flex size-3.5 shrink-0 items-center justify-center rounded-sm text-[9px] font-medium">
      {initialOf(by)}
    </span>
  )
}
