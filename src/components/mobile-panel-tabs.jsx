import { BookOpen, Bot, ListOrdered } from "lucide-react";

import useI18n from "@/hooks/use-i18n";

/**
 * Tab strip shown under the board on narrow screens (< lg), where the side
 * panels are stacked below the board instead of sitting in columns.
 * Switches between the right panel (training / AI coach) and move history.
 */
const MobilePanelTabs = ({ value, onChange, isLiveMode, className = "" }) => {
  const { t } = useI18n();

  const tabs = [
    {
      // The panel has its own inner tabs ("Training" / "AI Coach"), so the
      // strip uses a neutral name instead of repeating one of them.
      value: "coach",
      label: t("layout.tabCoach"),
      icon: isLiveMode ? Bot : BookOpen,
    },
    { value: "moves", label: t("layout.tabMoves"), icon: ListOrdered },
  ];

  return (
    <div
      role="tablist"
      className={`flex border-y border-border bg-card ${className}`}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              active
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <tab.icon className="h-4 w-4" />
            {tab.label}
          </button>
        );
      })}
    </div>
  );
};

export default MobilePanelTabs;
