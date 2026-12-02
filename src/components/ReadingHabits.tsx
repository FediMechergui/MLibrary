import { Flame, Trophy, Check, ArrowRight } from "@phosphor-icons/react";
import type { AppState } from "../types";
import {
  achievements,
  habitLocale,
  readingHabits,
} from "../lib/reading-habits";
import { comfortText } from "../lib/comfort-i18n";
export function HabitSummary({
  state,
  onOpen,
}: {
  state: AppState;
  onOpen?: () => void;
}) {
  const t = comfortText(state.language),
    stats = readingHabits(state);
  const minutes = Math.floor(stats.today / 60),
    percent = Math.min(100, (stats.today / (state.dailyGoal * 60)) * 100);
  return (
    <section className="habit-summary" aria-label={t.streak}>
      <div className="habit-heading">
        <Flame size={22} weight="duotone" />
        <div>
          <strong>
            {stats.streak} {t.days}
          </strong>
          <span>
            {t.streak} · {t.best}: {stats.best}
          </span>
        </div>
        {onOpen && (
          <button className="icon-button" aria-label={t.view} onClick={onOpen}>
            <ArrowRight size={20} />
          </button>
        )}
      </div>
      <div className="habit-goal">
        <span>{t.today}</span>
        <strong>
          {minutes} / {state.dailyGoal} min
        </strong>
      </div>
      <progress max={100} value={percent} aria-label={t.today} />
      <small>
        {percent >= 100
          ? t.goal
          : `${Math.max(0, state.dailyGoal - minutes)} ${t.remaining}`}
      </small>
    </section>
  );
}
export function AchievementGrid({ state }: { state: AppState }) {
  const t = comfortText(state.language),
    stats = readingHabits(state);
  return (
    <>
      <h2 className="milestones-title">
        {t.achievements}{" "}
        <small>
          {
            achievements.filter(
              (a) => state.achievements?.[a.id] || stats[a.metric] >= a.target,
            ).length
          }{" "}
          / {achievements.length}
        </small>
      </h2>
      <p className="panel-note">{t.hint}</p>
      <div className="milestone-grid">
        {achievements.map((a) => {
          const earned =
            !!state.achievements?.[a.id] || stats[a.metric] >= a.target;
          const percent = earned
            ? 100
            : Math.min(100, Math.floor((stats[a.metric] / a.target) * 100));
          return (
            <article
              key={a.id}
              className={`milestone ${earned ? "earned" : ""}`}
              data-achievement={a.id}
            >
              <div className="milestone-icon">
                <Trophy size={29} weight="duotone" />
              </div>
              <span className="eyebrow">{earned ? t.earned : t.locked}</span>
              <h3>{habitLocale(a.title, state.language)}</h3>
              <p>{habitLocale(a.detail, state.language)}</p>
              <progress
                value={percent}
                max={100}
                aria-label={habitLocale(a.title, state.language)}
              />
              <small>{percent}%</small>
              {earned && <Check className="earned-check" size={17} />}
            </article>
          );
        })}
      </div>
    </>
  );
}
