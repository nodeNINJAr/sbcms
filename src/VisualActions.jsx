import { ArrowRight } from 'lucide-react'

export function ActionGrid({ label, actions, className = '' }) {
  return <nav aria-label={label} className={'action-grid ' + className}>
    {actions.map(({href, icon:Icon, label, description, tone = 'green'}) =>
      <a className={'task-link task-' + tone} href={href} key={href}>
        <span className="task-icon"><Icon size={22} aria-hidden="true"/></span>
        <span className="task-text"><strong>{label}</strong><small>{description}</small></span>
        <ArrowRight size={16} className="task-arrow" aria-hidden="true"/>
      </a>
    )}
  </nav>
}

export function StatusFilters({ label, options, current, onSelect }) {
  return <div role="group" aria-label={label} className="status-filters">
    {options.map(({value, label, count, icon:Icon, tone = 'green'}) =>
      <button type="button" key={value} className={'status-pick task-' + tone} aria-pressed={current === value} onClick={() => onSelect(value)}>
        <span className="task-icon"><Icon size={19} aria-hidden="true"/></span>
        <span><strong>{count}</strong><small>{label}</small></span>
      </button>
    )}
  </div>
}
