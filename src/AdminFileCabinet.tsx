import { useState, type FormEvent } from 'react';
import { useAuth, useMutation, useQuery } from '@gencow/react';
import { api } from './gencow/api';
import { signIn, signOut } from './lib/auth';
import AdminFaq from './AdminFaq';
import AdminDocuments from './AdminDocuments';
import AdminContacts from './AdminContacts';
import AdminRag from './AdminRag';
import './admin-file-cabinet.css';

const acceptedFiles = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.hwp,.hwpx,.txt,.csv,.png,.jpg,.jpeg';

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AdminFileCabinet() {
  const { user, isAuthenticated } = useAuth();
  const [tab, setTab] = useState<'faq' | 'documents' | 'contacts' | 'rag' | 'files'>('faq');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notice, setNotice] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const access = useQuery(api.adminFaq.access, isAuthenticated ? {} : 'skip');
  const isAdmin = isAuthenticated && access.data?.allowed === true;
  const filesQuery = useQuery(api.adminFiles.list, isAdmin && tab === 'files' ? {} : 'skip');
  const { mutate: uploadFile, isPending: isUploading } = useMutation(api.adminFiles.upload);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage('');
    setNotice('');
    try {
      await signIn(email.trim(), password);
      setPassword('');
    } catch {
      setErrorMessage('로그인하지 못했습니다. 계정과 비밀번호를 확인해 주세요.');
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile || !isAdmin) return;
    const form = event.currentTarget;
    setErrorMessage('');
    setNotice('');
    try {
      await uploadFile({ file: selectedFile });
      setNotice(`${selectedFile.name} 파일을 비공개로 보관했습니다.`);
      setSelectedFile(null);
      form.reset();
      await filesQuery.refetch();
    } catch {
      setErrorMessage('업로드하지 못했습니다. 파일이 50MB 이하인지 확인해 주세요.');
    }
  }

  return (
    <main className="admin-page">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/" aria-label="아이엠그라운드 문의 홈으로 이동">
            <span className="brand-mark" aria-hidden="true">K</span>
            <span><strong>아이엠그라운드</strong><small>관리자</small></span>
          </a>
          {isAuthenticated && <div className="admin-account"><span>{user?.email}</span><button type="button" onClick={() => signOut()}>로그아웃</button></div>}
        </div>
      </header>

      <section className={isAdmin ? 'admin-content' : 'admin-content admin-entry'} aria-labelledby="admin-title">
        <div className="admin-page-heading">
          <h1 id="admin-title">지식 관리</h1>
          <p className="admin-intro">정보화 문의 FAQ, 참고문서, 담당업무를 관리합니다.</p>
        </div>

        {!isAuthenticated && <form className="admin-login-card" onSubmit={handleLogin}>
          <h2>관리자 로그인</h2>
          <p>등록된 관리자 계정으로 로그인해 주세요.</p>
          <label>이메일<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>비밀번호<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <button className="admin-primary" type="submit">로그인</button>
          <small>관리자 계정 생성 및 비밀번호 재설정은 이 화면에 연결되어 있지 않습니다.</small>
        </form>}

        {isAuthenticated && access.isLoading && <p role="status">관리자 권한을 확인하고 있습니다.</p>}
        {isAuthenticated && (access.error || access.data?.allowed === false) && <div className="admin-notice" role="alert">관리자 권한을 확인할 수 없습니다. 허용된 계정으로 다시 로그인해 주세요.</div>}

        {isAdmin && <div className="admin-workspace">
          <nav className="admin-workspace-nav" aria-label="관리자 메뉴">
            <button type="button" aria-current={tab === 'faq' ? 'page' : undefined} onClick={() => setTab('faq')}>FAQ 관리</button>
            <button type="button" aria-current={tab === 'documents' ? 'page' : undefined} onClick={() => setTab('documents')}>참고문서 관리</button>
            <button type="button" aria-current={tab === 'contacts' ? 'page' : undefined} onClick={() => setTab('contacts')}>담당업무 및 연락처</button>
            <button type="button" aria-current={tab === 'rag' ? 'page' : undefined} onClick={() => setTab('rag')}>RAG 검색 테스트</button>
            <button type="button" aria-current={tab === 'files' ? 'page' : undefined} onClick={() => setTab('files')}>문서 파일함</button>
          </nav>
          <div className="admin-workspace-main">
          {tab === 'faq' ? <AdminFaq /> : tab === 'documents' ? <AdminDocuments /> : tab === 'contacts' ? <AdminContacts /> : tab === 'rag' ? <AdminRag /> : <div>
          <form className="admin-upload-card" onSubmit={handleUpload}>
            <div><h2>문서 추가</h2><p>PDF, 한글, Office, 텍스트, CSV 및 이미지 파일 · 파일당 최대 50MB</p></div>
            <label className="admin-file-picker">파일 선택<input type="file" accept={acceptedFiles} onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)} /></label>
            {selectedFile && <span className="admin-selected-file">{selectedFile.name} · {formatSize(selectedFile.size)}</span>}
            <button className="admin-primary" type="submit" disabled={!selectedFile || isUploading}>{isUploading ? '업로드 중…' : '비공개로 업로드'}</button>
          </form>

          <section className="admin-documents" aria-labelledby="documents-title">
            <div className="admin-list-heading"><div><h2 id="documents-title">보관된 문서</h2><p>최신 문서 최대 100개</p></div><button type="button" onClick={() => filesQuery.refetch()} disabled={filesQuery.isLoading}>새로고침</button></div>
            {filesQuery.isLoading && <p className="admin-empty">문서 목록을 불러오고 있습니다.</p>}
            {filesQuery.error && <p className="admin-notice" role="alert">관리자 문서 목록을 불러오지 못했습니다. 다시 로그인하거나 잠시 뒤 새로고침해 주세요.</p>}
            {!filesQuery.isLoading && !filesQuery.error && filesQuery.data?.items.length === 0 && <p className="admin-empty">아직 보관된 문서가 없습니다. 위에서 첫 문서를 추가해 주세요.</p>}
            {filesQuery.data?.items.map((file) => <article className="admin-file-row" key={file.id}>
              <span className="admin-file-icon" aria-hidden="true">DOC</span>
              <div className="admin-file-info"><strong>{file.name}</strong><small>{formatSize(file.size)} · {file.type || '파일 형식 미상'} · 비공개</small></div>
              <a href={file.downloadUrl} target="_blank" rel="noreferrer">다운로드 <span aria-hidden="true">↗</span></a>
            </article>)}
          </section>
          <p className="admin-limit-note">업로드한 문서는 현재 파일함 보관용입니다. 문의 답변 검색이나 FAQ 근거로 자동 연결되지는 않습니다.</p>
          </div>}
          </div>
        </div>}

        {notice && <p className="admin-success" role="status">{notice}</p>}
        {errorMessage && <p className="admin-notice" role="alert">{errorMessage}</p>}
      </section>
      <footer className="admin-footer"><a href="/">정보화 문의 첫 화면으로 돌아가기</a></footer>
    </main>
  );
}
