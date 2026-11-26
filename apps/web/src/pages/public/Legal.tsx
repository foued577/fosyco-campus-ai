import { PublicHeader, Footer } from '../../components/Chrome';

/**
 * Politique de confidentialité et mentions légales.
 * Les champs [entre crochets] doivent être complétés par FoSyCo (raison sociale, adresse, contact DPO)
 * avant la mise en production : ils ne peuvent pas être inventés.
 */
function Doc({ title, children }: { title: string; children: React.ReactNode }) {
  return (<div><PublicHeader /><main className="mx-auto max-w-3xl px-5 py-14"><h1 className="mb-8 text-4xl font-extrabold">{title}</h1><div className="space-y-5 text-[1.02rem] leading-relaxed [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-bold [&_li]:ms-5 [&_li]:list-disc">{children}</div></main><Footer /></div>);
}

export function Privacy() {
  return (
    <Doc title="Politique de confidentialité">
      <p>FoSyCo Campus AI est un outil d'entraînement aux entretiens d'études en France, édité par FoSyCo ([raison sociale et adresse à compléter]). Il n'est ni un service de Campus France ni affilié à cet organisme.</p>
      <h2>Responsables de traitement</h2>
      <p>L'établissement qui vous a invité est responsable du traitement des données de son espace ; FoSyCo agit en tant que sous-traitant pour l'hébergement et le fonctionnement de la plateforme. Contact : [adresse e-mail de contact / DPO à compléter].</p>
      <h2>Données traitées</h2>
      <ul>
        <li>Compte : nom, e-mail, langue, mot de passe (stocké sous forme de hachage argon2id, jamais en clair).</li>
        <li>Profil déclaré : parcours, projet d'études et professionnel, préparation pratique. Seuls le prénom, le dernier diplôme et la formation souhaitée sont nécessaires.</li>
        <li>Entretiens : messages échangés, rapports d'évaluation, analyses de projet, objectifs.</li>
        <li>Documents facultatifs (CV, relevés) : uniquement avec votre consentement explicite, visibles par vous seul.</li>
        <li>Voix : en mode vocal, l'audio est transcrit en mémoire sur nos serveurs puis immédiatement effacé. Aucun enregistrement audio n'est conservé.</li>
      </ul>
      <h2>Finalité</h2>
      <p>Vous permettre de vous entraîner, de recevoir des retours pédagogiques et de suivre votre progression ; permettre à votre établissement de vous accompagner, dans la limite des droits d'accès qu'il a configurés.</p>
      <h2>Intelligence artificielle</h2>
      <p>Les modèles d'IA (conversation, transcription, synthèse vocale) fonctionnent sur des serveurs auto-hébergés. Vos données ne sont transmises à aucun fournisseur d'IA tiers et ne servent pas à entraîner de modèle. Le score produit est un indicateur pédagogique : il ne constitue ni une note officielle ni une prédiction d'admission ou de visa, et aucune décision vous concernant n'est prise de façon automatisée.</p>
      <h2>Qui peut voir vos données</h2>
      <p>Vous ; les administrateurs de votre établissement ; les collaborateurs qui vous suivent (ou tous les collaborateurs si votre établissement l'a choisi). Un établissement ne peut jamais accéder aux données d'un autre établissement. Vos documents personnels ne sont visibles que par vous.</p>
      <h2>Conservation</h2>
      <p>Vos données sont conservées tant que votre compte est actif dans l'espace de votre établissement, ou selon la durée de conservation définie par celui-ci.</p>
      <h2>Vos droits</h2>
      <p>Depuis « Paramètres », vous pouvez à tout moment télécharger vos données, supprimer votre historique d'entretiens, retirer vos consentements ou supprimer définitivement votre compte. Vous pouvez aussi exercer vos droits d'accès, de rectification, d'opposition et d'effacement auprès de votre établissement ou de FoSyCo, et introduire une réclamation auprès de l'autorité de protection des données compétente (en France : la CNIL).</p>
      <h2>Sécurité</h2>
      <p>Communications chiffrées (HTTPS), sessions révocables, isolation des données par établissement au niveau de la base de données, journalisation des actions d'administration.</p>
    </Doc>
  );
}

export function LegalNotice() {
  return (
    <Doc title="Mentions légales">
      <p><b>Éditeur :</b> FoSyCo – [raison sociale, forme juridique, adresse, numéro d'immatriculation à compléter].</p>
      <p><b>Directeurs de la publication :</b> Foued et Sylvie, fondateurs de FoSyCo.</p>
      <p><b>Hébergement :</b> [hébergeur ou auto-hébergement : nom et adresse à compléter].</p>
      <p><b>Indépendance :</b> FoSyCo Campus AI est un outil d'entraînement indépendant. Il n'est ni un service officiel de Campus France ni affilié à cet organisme. « Campus France » est cité uniquement pour désigner la procédure à laquelle l'outil prépare. Les ressources officielles mentionnées renvoient vers les sites publics de Campus France.</p>
      <p><b>Personnages :</b> les interlocuteurs virtuels (Claire Morel, Karim Haddad, Hélène Vasseur, Samuel Nkoulou) sont fictifs.</p>
      <p><b>Logiciels libres :</b> la liste des composants open source et de leurs licences figure dans la documentation technique (docs/LICENSES.md).</p>
      <p><b>Voix de synthèse :</b> voix féminine basée sur le corpus SIWIS (Université d’Édimbourg), licence CC BY 4.0 ; voix masculine basée sur le « French Single Speaker Speech Dataset », licence CC0.</p>
    </Doc>
  );
}
