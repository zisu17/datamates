-- 아파트 전월세 실거래. 한 행이 계약 한 건이다.
--
-- 행 전체가 같을 때만 접는다. 같은 단지·날짜·층·면적에 다른 호의 계약이 나란히 들어와서,
-- 식별 컬럼만으로 접으면 실제 계약이 사라진다.
{% set cols = ['sigungu_code', 'legal_dong', 'apt_name', 'apt_seq', 'jibun', 'deal_date', 'deposit_manwon', 'monthly_rent_manwon',
               'prev_deposit_manwon', 'prev_monthly_rent_manwon', 'exclusive_area_m2', 'floor_no', 'build_year',
               'contract_term', 'contract_type', 'renewal_right_used'] %}
with typed as (
    select
        {{ blank_to_null('sggCd') }}                            as sigungu_code,
        {{ blank_to_null('umdNm') }}                            as legal_dong,
        {{ blank_to_null('aptNm') }}                            as apt_name,
        {{ blank_to_null('aptSeq') }}                           as apt_seq,
        {{ blank_to_null('jibun') }}                            as jibun,
        make_date(int(dealYear), int(dealMonth), int(dealDay))  as deal_date,
        {{ manwon('deposit') }}                                 as deposit_manwon,
        {{ manwon('monthlyRent') }}                             as monthly_rent_manwon,
        {{ manwon('preDeposit') }}                              as prev_deposit_manwon,
        {{ manwon('preMonthlyRent') }}                          as prev_monthly_rent_manwon,
        cast({{ blank_to_null('excluUseAr') }} as decimal(10, 3)) as exclusive_area_m2,
        int({{ blank_to_null('`floor`') }})                     as floor_no,
        int({{ blank_to_null('buildYear') }})                   as build_year,
        {{ blank_to_null('contractTerm') }}                     as contract_term,
        {{ blank_to_null('contractType') }}                     as contract_type,
        {{ blank_to_null('useRRRight') }}                       as renewal_right_used,
        cast(_ingested_at as timestamp)                         as ingested_at
    from {{ source('raw', 'apt_rent') }}
)

select
    {{ dbt_utils.generate_surrogate_key(cols) }} as rent_key,
    {{ cols | join(',\n    ') }},
    max(ingested_at) as ingested_at
from typed
group by {{ cols | join(', ') }}
