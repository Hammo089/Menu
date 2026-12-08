import { Component, type ErrorInfo, type ReactNode } from 'react';
export default class PersonnelErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; attempt: number }
> {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      'Blanco personnel — erreur d’affichage',
      error.name,
      error.message,
      info.componentStack,
    );
  }
  render() {
    if (this.state.failed)
      return (
        <main className="hr-app hr-login" lang="fr" dir="ltr">
          <section className="hr-card" role="alert">
            <h1>La page n’a pas pu s’afficher.</h1>
            <p>
              Les données déjà enregistrées et les archives restent conservées. Les brouillons
              locaux ne sont pas supprimés.
            </p>
            <button
              type="button"
              onClick={() => this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))}
            >
              Réessayer l’affichage
            </button>
            <p>
              <a href="/admin/personnel?view=planning">Ouvrir directement le planning</a>
            </p>
            <p>
              <a href="/admin">Retour à l’administration</a>
            </p>
          </section>
        </main>
      );
    return <div key={this.state.attempt}>{this.props.children}</div>;
  }
}
