namespace Apex.Hrms.Application.Abstractions;

/// <summary>
/// Permanent storage of company logos: the contract and key rules of <see cref="IEvidenceStorage"/>, in a folder of its own
/// (<c>Company:LogoFolder</c>). Logos are not personal data, but the folder is kept and backed up with the database all the same.
/// </summary>
public interface ICompanyLogoStorage : IEvidenceStorage;
